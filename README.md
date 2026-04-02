# MCP DevSpaces Logs

Model Context Protocol (MCP) server for retrieving logs from OpenShift Dev Spaces remote dev server pods running in Kubernetes.

## Features

- 🔍 Auto-detects IDE directory from pod
- 📦 Finds pods by pattern matching
- 📝 Retrieves Java exceptions and errors from IDE logs
- ⚡ Integrates seamlessly with Claude Code for debugging

## Installation

```bash
cd mcp-devspaces-logs
npm install
npm run build
```

## Configuration

Add this MCP server to your Claude Code configuration:

### For Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "devspaces-logs": {
      "command": "node",
      "args": ["/path/to/devspaces-gateway-plugin/mcp-devspaces-logs/dist/index.js"]
    }
  }
}
```

### For Claude Code CLI

The server should be auto-discovered if it's in your project directory, or you can add it to your MCP settings.

## Usage

Once configured, Claude can use the `get_remote_dev_server_exceptions` tool to retrieve Java exceptions and errors from your remote dev server pods.

### Tool Parameters

- `pod_pattern` (optional): Pattern to match pod name (default: "workspace")
- `ide_dir` (optional): IDE directory name (e.g., "IntelliJIdea2025.2", "PyCharm2024.3"). Auto-detected if not provided.
- `log_file` (optional): Log file name (default: "idea.log")
- `since_timestamp` (optional): Only show errors in log after this timestamp (format: "YYYY-MM-DD HH:MM:SS,mmm"). If not provided, shows all errors.

### Example Usage with Claude

```
Get the exceptions from my remote dev server pod
```

Claude will:
1. Find the pod matching "workspace*"
2. Auto-detect the IDE directory
3. Filter the log file for Java exceptions and errors
4. Analyze any stack traces or errors

### Advanced Usage

```
Get exceptions from pod matching "my-workspace"
```

```
Get exceptions from PyCharm pod since a specific timestamp
```

## Prerequisites

- `kubectl` must be installed and configured with access to your OpenShift cluster
- The current kubectl context must be set to the cluster with your Dev Spaces pods
- Sufficient permissions to exec into pods

## How It Works

1. Uses `kubectl get pod` with grep to find pods matching the pattern
2. Auto-detects IDE directory by listing `~/.cache/JetBrains/` directory in the pod
3. Executes `kubectl exec` to retrieve and filter the log file for Java exceptions and errors
4. Returns the filtered exceptions for Claude to analyze

## Development

### Build

```bash
npm run build
```

### Watch mode

```bash
npm run watch
```

## License

Apache-2.0
