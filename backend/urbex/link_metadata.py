import asyncio
import socket
from dataclasses import dataclass
from html.parser import HTMLParser
from ipaddress import IPv4Address, IPv6Address, ip_address, ip_network

import httpx

PAGE_TIMEOUT = 3.0
MAX_REDIRECTS = 3
MAX_HTML_BYTES = 64 * 1024
GLOBAL_UNICAST_V6 = ip_network("2000::/3")
TITLE_KEYS = ("og:title", "twitter:title")
DESCRIPTION_KEYS = ("og:description", "description", "twitter:description")


@dataclass(frozen=True)
class PageMetadata:
    title: str | None = None
    description: str | None = None


class MetadataParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta: dict[str, str] = {}
        self.title: list[str] = []
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        if tag == "title":
            self.in_title = True
        elif tag == "meta":
            fields = dict(attrs)
            key = (fields.get("property") or fields.get("name") or "").casefold()
            value = (fields.get("content") or "").strip()
            if key in TITLE_KEYS + DESCRIPTION_KEYS and value:
                self.meta.setdefault(key, value)

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title.append(data)

    def metadata(self) -> PageMetadata:
        title = next((self.meta[key] for key in TITLE_KEYS if key in self.meta), None)
        description = next((self.meta[key] for key in DESCRIPTION_KEYS if key in self.meta), None)
        return PageMetadata(
            title=title or ("".join(self.title).strip() or None), description=description
        )


def is_public(address: IPv4Address | IPv6Address) -> bool:
    if isinstance(address, IPv6Address):
        if address.ipv4_mapped is not None:
            return is_public(address.ipv4_mapped)
        if (
            address not in GLOBAL_UNICAST_V6
            or address.sixtofour
            or address.teredo
            or address.scope_id
        ):
            return False
    return address.is_global and not address.is_multicast


async def resolve_public(url: httpx.URL) -> str | None:
    if (
        url.scheme not in {"http", "https"}
        or not url.raw_host
        or url.userinfo
        or url.port is not None
    ):
        return None
    records = await asyncio.get_running_loop().getaddrinfo(
        url.raw_host.decode("ascii"), None, type=socket.SOCK_STREAM
    )
    addresses = [ip_address(record[4][0]) for record in records]
    if not addresses or not all(map(is_public, addresses)):
        return None
    return str(min(addresses, key=lambda address: address.version))


async def read_metadata(response: httpx.Response) -> PageMetadata:
    media_type = response.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type not in {"text/html", "application/xhtml+xml"}:
        return PageMetadata()
    if response.headers.get("content-encoding", "identity").lower() != "identity":
        return PageMetadata()

    data = bytearray()
    async for chunk in response.aiter_bytes():
        data.extend(chunk[: MAX_HTML_BYTES - len(data)])
        if len(data) == MAX_HTML_BYTES:
            break
    parser = MetadataParser()
    try:
        parser.feed(data.decode(response.encoding or "utf-8", errors="replace"))
        parser.close()
    except (LookupError, AssertionError):
        return PageMetadata()
    return parser.metadata()


async def fetch_metadata(
    raw_url: str, *, transport: httpx.AsyncBaseTransport | None = None
) -> PageMetadata:
    try:
        async with asyncio.timeout(PAGE_TIMEOUT):
            url = httpx.URL(raw_url)
            for _ in range(MAX_REDIRECTS + 1):
                ip = await resolve_public(url)
                if ip is None:
                    break

                # Pin DNS for this hop. Keep the original host for routing and TLS verification.
                async with (
                    httpx.AsyncClient(transport=transport, trust_env=False) as client,
                    client.stream(
                        "GET",
                        url.copy_with(host=ip),
                        headers={
                            "Host": url.netloc.decode("ascii"),
                            "Accept": "text/html, application/xhtml+xml",
                            "Accept-Encoding": "identity",
                        },
                        extensions={"sni_hostname": url.raw_host.decode("ascii")},
                    ) as response,
                ):
                    if response.has_redirect_location:
                        url = url.join(response.headers["location"])
                        continue
                    response.raise_for_status()
                    return await read_metadata(response)
    except (httpx.HTTPError, httpx.InvalidURL, OSError, ValueError):
        pass
    return PageMetadata()
