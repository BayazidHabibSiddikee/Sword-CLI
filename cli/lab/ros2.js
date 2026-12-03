/**
 * cli/lab/ros2.js — ROS 2 CLI adapter (Phase 4).
 *
 * Wraps ros2 for environment diagnosis and inspection:
 *   doctor        Run ros2 doctor (environment health check)
 *   node-list     List active ROS 2 nodes
 *   topic-list    List active topics with optional type info
 *   topic-info    Show details for a specific topic
 *   service-list  List active services
 *   param-list    List parameters for a node
 *   pkg-list      List installed ROS 2 packages
 *   interface-show  Show message/service/action interface definition
 *   version       ROS 2 and Python version info
 *
 * All actions are read-only — no hardware risk.
 * Requires a sourced ROS 2 environment: source /opt/ros/<distro>/setup.bash
 */

import { spawnTool, probeVersion, labResult, isAvailable } from './adapter-base.js';

const BIN = 'ros2';

export const ADAPTER_META = {
  name: 'lab_ros2',
  category: 'robotics',
  description: 'ROS 2 CLI: environment health, node/topic/service inspection, package listing, interface definitions.',
  capabilities: ['read'],
  risk: 'low',
  permissions: [],
  dependencies: [{ executable: BIN, optional: false }],
  timeoutMs: 30000,
};

export const ACTIONS = [
  { name: 'doctor',         description: 'Run ros2 doctor — environment health check',          requiresHardwareApproval: false },
  { name: 'node-list',      description: 'List active ROS 2 nodes',                             requiresHardwareApproval: false },
  { name: 'topic-list',     description: 'List active topics (optionally with type info)',       requiresHardwareApproval: false },
  { name: 'topic-info',     description: 'Show publisher/subscriber info for a topic',           requiresHardwareApproval: false },
  { name: 'service-list',   description: 'List active ROS 2 services',                          requiresHardwareApproval: false },
  { name: 'param-list',     description: 'List parameters for a node',                          requiresHardwareApproval: false },
  { name: 'pkg-list',       description: 'List installed ROS 2 packages',                       requiresHardwareApproval: false },
  { name: 'interface-show', description: 'Show message/service/action interface definition',    requiresHardwareApproval: false },
  { name: 'version',        description: 'Report ROS 2 distribution and Python version',        requiresHardwareApproval: false },
];

export async function run(action, args = {}, opts = {}) {
  const toolVersion = await probeVersion(BIN, ['--help'])
    .catch(() => null);
  const start = Date.now();

  const ros2 = async (cliArgs, timeoutMs = 15000) => {
    const r = await spawnTool(BIN, cliArgs, { timeoutMs, signal: opts.signal });
    r.durationMs = Date.now() - start;
    return r;
  };

  if (action === 'version') {
    const r = await ros2(['doctor', '--report-failed'], 20000);
    // ros2 doctor exits non-zero when issues found, but we still want the report
    const v = r.stdout.match(/ROS (\S+)/)?.[0] ?? null;
    return labResult({ adapter: 'ros2', action, spawnResult: { ...r, exitCode: 0 }, payload: { version: v, report: r.stdout.slice(0, 2000) }, toolVersion: v });
  }

  if (action === 'doctor') {
    const r = await ros2(['doctor', '--report-failed'], 30000);
    const warnings = r.stdout.split('\n').filter(l => /WARN|ERROR|FAIL/i.test(l)).map(l => l.trim()).filter(Boolean);
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { warnings, warningCount: warnings.length }, toolVersion });
  }

  if (action === 'node-list') {
    const r = await ros2(['node', 'list']);
    const nodes = r.stdout.trim().split('\n').filter(Boolean);
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { nodes, count: nodes.length }, toolVersion });
  }

  if (action === 'topic-list') {
    const withTypes = args.types ? ['-t'] : [];
    const r = await ros2(['topic', 'list', ...withTypes]);
    const lines = r.stdout.trim().split('\n').filter(Boolean);
    const topics = args.types
      ? lines.map(l => { const [name, type] = l.split(/\s+/); return { name, type }; })
      : lines.map(name => ({ name }));
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { topics, count: topics.length }, toolVersion });
  }

  if (action === 'topic-info') {
    const topic = args.topic ?? args.name;
    if (!topic) return labResult({ adapter: 'ros2', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'topic-info requires args.topic' });
    const r = await ros2(['topic', 'info', topic, '--verbose']);
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { topic, info: r.stdout }, toolVersion });
  }

  if (action === 'service-list') {
    const r = await ros2(['service', 'list']);
    const services = r.stdout.trim().split('\n').filter(Boolean);
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { services, count: services.length }, toolVersion });
  }

  if (action === 'param-list') {
    const node = args.node ?? args.name;
    if (!node) return labResult({ adapter: 'ros2', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'param-list requires args.node' });
    const r = await ros2(['param', 'list', node]);
    const params = r.stdout.trim().split('\n').filter(Boolean);
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { node, params }, toolVersion });
  }

  if (action === 'pkg-list') {
    const r = await ros2(['pkg', 'list']);
    const packages = r.stdout.trim().split('\n').filter(Boolean);
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { packages, count: packages.length }, toolVersion });
  }

  if (action === 'interface-show') {
    const iface = args.interface ?? args.name;
    if (!iface) return labResult({ adapter: 'ros2', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: 'interface-show requires args.interface (e.g. std_msgs/msg/String)' });
    const r = await ros2(['interface', 'show', iface]);
    return labResult({ adapter: 'ros2', action, spawnResult: r, payload: { interface: iface, definition: r.stdout }, toolVersion });
  }

  return labResult({ adapter: 'ros2', action, spawnResult: { available: isAvailable(BIN), exitCode: 1, stdout: '', stderr: '' }, error: `Unknown ROS 2 action: ${action}. Available: ${ACTIONS.map(a => a.name).join(', ')}` });
}
