#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

interface GetLogParams {
  pod_pattern?: string;
  ide_dir?: string;
  log_file?: string;
  since_timestamp?: string;
}

interface PodInfo {
  podName: string;
  ideDir?: string;
}

/**
 * Find the pod matching the pattern
 */
async function findPod(pattern: string): Promise<string> {
  const command = `kubectl get pod -o name | grep -o '${pattern}\\S\\+' | head -n 1 | sed 's/^pod\\///'`;

  try {
    const { stdout, stderr } = await execAsync(command);
    if (stderr && !stdout) {
      throw new Error(`Failed to find pod: ${stderr}`);
    }

    const podName = stdout.trim();
    if (!podName) {
      throw new Error(`No pod found matching pattern: ${pattern}`);
    }

    return podName;
  } catch (error) {
    throw new Error(`Error finding pod: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Auto-detect IDE directory from the pod
 */
async function detectIdeInfo(podName: string): Promise<PodInfo> {
  const command = `kubectl exec ${podName} -- sh -c 'ls -1 $HOME/.cache/JetBrains/ 2>/dev/null | grep -E "^[A-Za-z]+[0-9]+\\.[0-9]+$" | head -1'`;

  try {
    const { stdout } = await execAsync(command);
    const ideDir = stdout.trim();

    if (ideDir && ideDir.match(/^[A-Za-z]+\d+\.\d+$/)) {
      return {
        podName,
        ideDir,
      };
    }

    return { podName };
  } catch (error) {
    // If detection fails, just return the pod name
    return { podName };
  }
}

/**
 * Retrieve exceptions from the remote dev server pod logs
 */
async function getRemoteDevServerExceptions(params: GetLogParams): Promise<string> {
  const podPattern = params.pod_pattern || 'workspace';
  const logFile = params.log_file || 'idea.log';

  // Find the pod
  const podName = await findPod(podPattern);

  // Detect or use provided IDE directory
  let ideDir = params.ide_dir;

  if (!ideDir) {
    const podInfo = await detectIdeInfo(podName);
    ideDir = podInfo.ideDir;
  }

  if (!ideDir) {
    throw new Error('Could not detect IDE directory. Please provide ide_dir parameter (e.g., "IntelliJIdea2025.2").');
  }

  // Construct log path
  const logPath = `$HOME/.cache/JetBrains/${ideDir}/log/${logFile}`;

  // Build kubectl exec command with exception filtering
  // Match Java exception patterns more precisely:
  // - Lines with "Exception:" or "Error:" (actual exception messages)
  // - Stack trace lines starting with "at " or "Caused by:"
  // - Include context around matches
  const exceptionFilter = "grep -E \"^[0-9-]+ [0-9:,]+ \\[.*\\].*\\(\\(Exception|Error\\):|Caused by:|Throwable\\)\" -A 15 -B 2 || echo \"No exceptions found in log\"";

  // Add timestamp filter if since_timestamp is provided
  let timestampFilter = '';
  if (params.since_timestamp) {
    // Use awk to filter lines with timestamps after the given timestamp
    timestampFilter = ` | awk -v since="${params.since_timestamp}" '$0 ~ /^[0-9]+-[0-9]+-[0-9]+ [0-9]+:[0-9]+:[0-9]+,[0-9]+/ { if ($1 " " $2 > since) print; next } { print }'`;
  }

  const command = `kubectl exec ${podName} -- sh -c 'cat ${logPath}${timestampFilter} | ${exceptionFilter}'`;

  try {
    const { stdout, stderr } = await execAsync(command, {
      maxBuffer: 10 * 1024 * 1024, // 10MB buffer for large logs
    });

    if (stderr && !stdout) {
      throw new Error(`Failed to retrieve log: ${stderr}`);
    }

    return stdout;
  } catch (error) {
    throw new Error(`Error retrieving log: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Create and start the MCP server
 */
async function main() {
  const server = new Server(
    {
      name: 'mcp-devspaces-logs',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Define the tool
  const tools: Tool[] = [
    {
      name: 'get_remote_dev_server_exceptions',
      description: 'Retrieve Java exceptions and errors from an OpenShift Dev Spaces remote dev server pod running in Kubernetes. The tool finds the pod by pattern, detects the IDE directory, and filters the log file for exceptions, errors, and stack traces.',
      inputSchema: {
        type: 'object',
        properties: {
          pod_pattern: {
            type: 'string',
            description: 'Pattern to match pod name (default: "workspace")',
          },
          ide_dir: {
            type: 'string',
            description: 'IDE directory name (e.g., "IntelliJIdea2025.2", "PyCharm2024.3"). Auto-detected if not provided.',
          },
          log_file: {
            type: 'string',
            description: 'Log file name (default: "idea.log")',
          },
          since_timestamp: {
            type: 'string',
            description: 'Only show errors in log after this timestamp (format: "YYYY-MM-DD HH:MM:SS,mmm"). If not provided, shows all errors.',
          },
        },
      },
    },
  ];

  // Handle tool list requests
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools };
  });

  // Handle tool execution
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (request.params.name === 'get_remote_dev_server_exceptions') {
      try {
        const params = request.params.arguments as GetLogParams;
        const logContent = await getRemoteDevServerExceptions(params);

        return {
          content: [
            {
              type: 'text',
              text: logContent,
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: 'text',
              text: `Error: ${error instanceof Error ? error.message : String(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    throw new Error(`Unknown tool: ${request.params.name}`);
  });

  // Start server with stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error('MCP DevSpaces Logs server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
