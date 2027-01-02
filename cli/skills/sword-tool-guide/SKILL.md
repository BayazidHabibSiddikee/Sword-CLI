---
name: sword-tool-guide
description: Choose among 30 SwordCLI tools and Lab adapters for evidence review, engineering validation, knowledge retrieval, and character handoffs.
---

# SwordCLI tool selection

Use the tool schema for the current session. Prefer the narrowest tool that can
answer the question. Start with local evidence, keep approval decisions intact,
and distinguish unavailable tools from checks that ran and found nothing.

| Built-in tool | When to use it |
| --- | --- |
| `list_files` | Map a project before opening files. Hidden and generated paths may be omitted. |
| `search_files` | Locate a setting, symbol, or log marker. Use literal matching unless a pattern is necessary. |
| `read_file` | Confirm surrounding context and read the complete file before editing it. |
| `write_file` | Create a requested file or replace content after reviewing the existing file. |
| `edit_file` | Make one exact replacement after reading the file. Re-read if the baseline changed. |
| `apply_patch` | Apply related edits together when file changes should succeed or fail as a group. |
| `run_command` | Run a local checker, test, or build with explicit arguments. Check exit status and diagnostics. |
| `read_pdf` | Read selected pages of a local report or datasheet. A missing text layer limits extraction. |
| `web_search` | Find public documentation or advisories. Keep private names, logs, and secrets out of queries. |
| `fetch_web` | Read a public source directly to confirm what a search result claims. |
| `download_book` | Save a requested public technical reference. Check the edition before relying on it. |
| `load_skill` | Retrieve focused workflow instructions by exact skill name. |
| `read_engineering_skill_resource` | Inspect a bundled reference or helper using its skill-relative path. |
| `task` | Delegate a bounded read-only evidence review when parallel work is authorized. Check the cited evidence yourself. |
| `save_to_rag` | Store a durable, redacted project decision for later retrieval. |
| `upload_knowledge` | Index a user-selected document for repeated retrieval. Use the original for precise quotations. |
| `list_characters` | Find local character cards before using a name in character tools. |
| `character_memory_load` | Retrieve recent stored context for a known character. |
| `character_memory_search` | Find prior context on a specific component. Recheck stale claims against current files. |
| `character_memory_save` | Record confirmed and durable decisions for the specified character. Omit secrets. |
| `character_chat_history` | Recover an earlier decision from a specific pair of characters. |
| `character_task_add` | Queue a requested follow-up with an owner and a verifiable outcome. A queued task is still pending. |
| `character_task_list` | Review pending character tasks before opening duplicates. |
| `fetch_web_rendered` | Read a public JavaScript-rendered page when `fetch_web` cannot expose its content. |
| `pixelrag_capture` | Capture a requested public page to local evidence files; check its output location and approval. |
| `read_email` | Read a user-requested mailbox view only when the configured account and scope are clear. |
| `telegram_get_updates` | Read recent updates from the configured bot; avoid exposing unrelated messages. |
| `create_character` | Create a requested local character card from a supplied image and description. |
| `delete_character` | Delete a local character only after explicit confirmation of the exact character name. |
| `export_character` | Export a known local character in the requested supported format. |
| `character_watch_files` | Start a requested local file watch; confirm paths and stop behavior before enabling it. |
| `send_email` | Send only the message the user approved to the specified recipients; verify SMTP configuration and attachments. |
| `telegram_send` | Send only the requested content through the configured bot; confirm destination and message first. |
| `character_chat` | Send a scoped message between local characters and include only relevant context. |
| `character_task_update` | Update a known task with the requested status and evidence-backed result. |
| `character_task_remove` | Remove a known task only after the user requests or confirms removal. |
| `character_task_process` | Process an authorized character queue with a low concurrency limit and bounded tools. |
| `search_kali_tools` | Search the bundled package and executable index; confirm the chosen entry on Kali's live documentation before describing it. |

## Engineering Lab

SwordCLI has 38 model-callable built-in tools. These seven Lab adapters are
separate CLI workflows, called through `run_command`; they are not standalone
function tools in the model schema. In a checkout, use `sword lab`; installed
engineering and combined packages also provide the `sword` launcher. Check
`sword lab status` for local availability. If the launcher or adapter is absent,
explain which check remains unverified. Use normal command approvals and any
device-specific approvals.

| Adapter | Useful starting action |
| --- | --- |
| `kicad` | `drc` for board design rules or `erc` for schematic connectivity and electrical rules. |
| `arduino` | `compile` to test a sketch for its intended board without uploading. |
| `esptool` | `chip-info` to identify the connected device before selecting a firmware target. |
| `ngspice` | `run-netlist` to check a circuit prediction against simulation with stated model assumptions. |
| `ros2` | `doctor` for local environment health or `interface-show` to verify message definitions. |
| `freecad` | `open-info` to verify the model opens and inspect its object summary. |
| `serial` | `list-ports` to identify candidate devices before opening a port. |
