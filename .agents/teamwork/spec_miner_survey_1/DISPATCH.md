## 2026-10-05T08:13:41Z
You are spec_miner_survey_1 (type: teamwork_preview_spec_miner).
Your working directory is: /home/sword/Documents/Characters/.agents/teamwork/spec_miner_survey_1
Parent Orchestrator Conversation ID: 6cb63416-385c-4742-9765-9c8af2704093

1. Read the original user request at: /home/sword/Documents/Characters/.agents/teamwork/ORIGINAL_REQUEST.md
2. Read the domain skill at: /home/sword/.gemini/config/skills/auto-skill-swordcli-architecture-and-context/SKILL.md
3. Target Codebase: /home/sword/Documents/Characters (SwordCLI / character-flow CLI agent project).
4. Mission (Read-Only Survey):
   Mine the complete CLI surface and specifications:
   - All CLI flags and options (e.g., `--json`, `--prompt`, `--session`, `--local`, `--shared`, `-v`, `-h`, etc.), their definitions, defaults, parsers, and validation rules.
   - All subcommands and command entry points (e.g., `mcp`, `routine`, `sword`, etc.), their argument handlers, and execution paths.
   - Any known CLI defects, quirks, or edge cases related to flag parsing, missing flags, invalid options, help output, and formatting.
5. Deliverable:
   Write a comprehensive survey report to:
   /home/sword/Documents/Characters/.agents/teamwork/spec_miner_survey_1/survey.md
   and write a handoff report at:
   /home/sword/Documents/Characters/.agents/teamwork/spec_miner_survey_1/handoff.md
6. When finished, send a message to Parent Orchestrator (Recipient: "6cb63416-385c-4742-9765-9c8af2704093") using `send_message` with your summary and file paths.
