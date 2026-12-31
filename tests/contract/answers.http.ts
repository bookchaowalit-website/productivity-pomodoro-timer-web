import { expect, test, type APIResponse } from "@playwright/test";
import Ajv from "ajv";
import { send } from "../http";
import schema from "./answers.schema.json";

// What callers read. A change to a shape fails here until answers.schema.json says so.
const ajv = new Ajv({ allErrors: true, allowUnionTypes: true }).addSchema(schema);

function check(value: unknown, name: keyof typeof schema.definitions) {
  const valid = ajv.validate(`answers#/definitions/${name}`, value);
  expect(valid, `${name}: ${ajv.errorsText()} in ${JSON.stringify(value).slice(0, 500)}`).toBe(true);
}

async function matches(response: APIResponse, name: keyof typeof schema.definitions) {
  const body = await response.json();
  check(body, name);
  return body;
}

const call = (method: string, params?: object) => ({ jsonrpc: "2.0", id: 1, method, params });

test("GET /api/health keeps its shape", async ({ request }) => {
  await matches(await request.get("/api/health"), "health");
});

test("the MCP answers keep their shapes", async ({ request }) => {
  await matches(await send(request, "/api/mcp", call("initialize")), "initialize");
  await matches(await send(request, "/api/mcp", call("tools/list")), "toolList");
  const result = await matches(await send(request, "/api/mcp", call("tools/call", { name: "get_timer_modes" })), "toolResult");
  check(JSON.parse(result.result.content[0].text), "modes");
});

test("MCP errors keep their shape, and a notification gets no reply", async ({ request }) => {
  for (const body of ["{", "[]", call("nope"), call("tools/call", { name: "nope" })]) {
    await matches(await send(request, "/api/mcp", body), "failure");
  }
  for (const method of ["notifications/initialized", "ping", "tools/list"]) {
    const response = await send(request, "/api/mcp", { jsonrpc: "2.0", method });
    expect(response.status(), method).toBe(202);
    expect(await response.text(), method).toBe("");
  }
});
