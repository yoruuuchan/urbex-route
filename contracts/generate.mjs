import { writeFile } from "node:fs/promises";
import openapiTS, { astToString } from "openapi-typescript";
import ts from "typescript";

const schema = new URL("./openapi.json", import.meta.url);
const ast = await openapiTS(schema, {
  defaultNonNullable: false,
  transform(schemaObject) {
    if (schemaObject.format === "binary") {
      return ts.factory.createTypeReferenceNode("Blob");
    }
  },
});

await writeFile(
  new URL("./api.d.ts", import.meta.url),
  "// Generated from openapi.json by npm run generate.\n" + astToString(ast),
);
