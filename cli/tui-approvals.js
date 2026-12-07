import { getTool } from './tool-registry.js';

const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function requiresTuiToolApproval(toolName) {
  if (typeof toolName !== 'string' || !toolName) return true;
  const tool = getTool(toolName);
  if (!tool || !Array.isArray(tool.capabilities) || tool.capabilities.length === 0) return true;
  return tool.capabilities.some((capability) => capability !== 'read')
    || !Array.isArray(tool.permissions)
    || tool.permissions.length > 0;
}

export async function approveTuiToolCall({ toolName, args, context, sessionId, ask }) {
  if (
    typeof toolName !== 'string' ||
    !toolName ||
    !context ||
    typeof context !== 'object' ||
    Array.isArray(context) ||
    context.sessionId !== sessionId ||
    typeof sessionId !== 'string' ||
    !sessionId ||
    typeof context.requestId !== 'string' ||
    !REQUEST_ID_PATTERN.test(context.requestId) ||
    typeof context.toolCallId !== 'string' ||
    !context.toolCallId ||
    context.toolCallId.length > 256 ||
    /[\u0000-\u001f\u007f]/.test(context.toolCallId) ||
    !args ||
    typeof args !== 'object' ||
    Array.isArray(args)
  ) {
    return false;
  }

  if (!requiresTuiToolApproval(toolName)) return true;
  if (typeof ask !== 'function') return false;

  let serializedArgs;
  try {
    serializedArgs = JSON.stringify(args);
  } catch {
    return false;
  }
  if (typeof serializedArgs !== 'string') return false;

  const answer = await ask(
    `\n   Approve tool "${toolName}" for session "${sessionId}" ` +
    `(request ${context.requestId}, call ${context.toolCallId})?\n` +
    `   Arguments: ${serializedArgs.slice(0, 2000)}\n   Approve? [y/N] `
  );
  return typeof answer === 'string' && /^(y|yes)$/i.test(answer.trim());
}
