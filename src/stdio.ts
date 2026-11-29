#!/usr/bin/env node
// Local stdio entry point, for Claude Desktop or any client that launches servers as a process.

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

await createServer().connect(new StdioServerTransport());
