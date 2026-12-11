# Pitbox plugin for Claude Code

This plugin adds the `pitbox` operator Skill and the Pitbox MCP server to Claude Code. The Skill maps requests such as "install the docx skill from anthropics/skills" to the matching `pitbox` command and always previews before it changes anything. For one project only, it maps the request to `pitbox project install` (see [Project Skills](../../docs/site/how-to/project-skills.md)). The MCP server lets Claude Code search your Skill registry and request installs or changes that you approve.

## Requirements

- The Pitbox CLI on your PATH: `npm install -g @pitbox/cli`
- A Pitbox workspace: `pitbox init <folder>`

## Install

In Claude Code:

```text
/plugin marketplace add elmokirk/pitbox
/plugin install pitbox@pitbox
```

The plugin never copies or deletes Skill folders by hand and never accepts security findings for you: it shows them and asks first.

## Learn more

- [Connect agents](../../docs/site/how-to/connect-agents.md)
- [MCP tools](../../docs/site/reference/mcp-tools.md)
- [Install a Skill library](../../docs/site/how-to/install-a-skill-library.md)
- [Project Skills](../../docs/site/how-to/project-skills.md)
- License: MIT
