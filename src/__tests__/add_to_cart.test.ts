// Unit test for heb_add_to_cart tool
import { registerTools } from "../tools.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import assert from "assert";

// Mock McpServer that captures registered tools
class MockServer implements McpServer {
  tools: Record<string, any> = {};
  registerTool(name: string, meta: any, fn: any) {
    this.tools[name] = fn;
  }
  registerResource() {}
}

// Mock HEB client
const mockClient = {
  session: {},
  addToCart: async (product_id: string, sku_id: string | undefined, quantity: number) => {
    return { success: true, errors: [], cart: { itemCount: 1, subtotal: { formatted: "$5.00" } } };
  },
};

const getClient = () => mockClient as any;

(async () => {
  const server = new MockServer();
  // Register all tools (ignore TypeScript type checks)
  // @ts-ignore
  registerTools(server, getClient, {});

  const toolFn = server.tools["heb_add_to_cart"];
  assert.ok(toolFn, "heb_add_to_cart tool should be registered");

  const result = await toolFn({
    product_id: "prod123",
    quantity: 1.25,
    sku_id: undefined,
    response_format: "markdown",
  });

  // Expect success message and structured content with fractional quantity
  assert.ok(result.content[0].text.includes("Updated cart!"), "Success message present");
  assert.equal(result.structuredContent?.quantity, 1.25);
})();
