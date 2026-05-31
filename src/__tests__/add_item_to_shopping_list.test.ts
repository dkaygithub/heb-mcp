// Unit test for heb_add_item_to_shopping_list tool
import { registerTools } from "../tools.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import assert from "assert";

// Mock McpServer that captures registered tools
class MockServer implements McpServer {
  tools: Record<string, any> = {};
  // only methods we need
  registerTool(name: string, meta: any, fn: any) {
    this.tools[name] = fn;
  }
  // other methods stubbed
  registerResource() {}
  // ... other required methods can be no-ops
}

// Mock HEB client
const mockClient = {
  session: {},
  addItemToShoppingList: async (session: any, list_id: string, product_id: string, quantity: number, sku_id?: string) => {
    return {
      listId: list_id,
      productId: product_id,
      quantity,
      skuId: sku_id ?? "sku-mocked",
      // mock other fields as needed
    };
  },
};

// getClient returns mock client
const getClient = () => mockClient as any;

(async () => {
  const server = new MockServer();
  // Register all tools (the function expects options but we can pass empty object)
  // @ts-ignore – we only need tools registration
  registerTools(server, getClient, {});

  const toolFn = server.tools["heb_add_item_to_shopping_list"];
  assert.ok(toolFn, "heb_add_item_to_shopping_list tool should be registered");

  const result = await toolFn({
    list_id: "list123",
    product_id: "prod456",
    quantity: 2,
    sku_id: undefined,
    response_format: "markdown",
  });

  // Expect the response to contain success message and structured content
  assert.ok(result.content[0].text.includes("Added/updated item in shopping list list123"), "Success message present");
  assert.equal(result.structuredContent?.list_id, "list123");
  assert.equal(result.structuredContent?.product_id, "prod456");
  assert.equal(result.structuredContent?.quantity, 2);
  console.log("add_item_to_shopping_list test passed");
})();
