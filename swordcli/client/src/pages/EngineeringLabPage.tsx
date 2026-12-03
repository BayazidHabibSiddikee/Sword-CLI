/**
 * EngineeringLabPage — Engineering tool status and usage guide (Phase 5).
 */
import { Wrench, Cpu, CircuitBoard, Bot, Box, Radio } from 'lucide-react'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'

interface LabSection {
  id: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  tools: Array<{ name: string; version?: string; installed: boolean; installHint?: string }>
  commands: Array<{ cmd: string; desc: string }>
}

const LAB_SECTIONS: LabSection[] = [
  {
    id: 'electronics', label: 'Electronics / PCB', icon: CircuitBoard,
    tools: [
      { name: 'kicad-cli', version: '10.0.8', installed: true },
      { name: 'ngspice',   version: '45.2',   installed: true },
      { name: 'sigrok-cli', installed: false, installHint: 'sudo apt install sigrok' },
    ],
    commands: [
      { cmd: 'sword lab kicad drc --file my_pcb.kicad_pcb',   desc: 'Run Design Rules Check' },
      { cmd: 'sword lab kicad export-gerbers --file pcb.kicad_pcb', desc: 'Export Gerbers for fab' },
      { cmd: 'sword lab ngspice run-netlist --file circuit.sp', desc: 'Simulate SPICE netlist' },
    ],
  },
  {
    id: 'embedded', label: 'Embedded / Firmware', icon: Cpu,
    tools: [
      { name: 'arduino-cli', version: '1.6.0', installed: true },
      { name: 'esptool',     installed: false, installHint: 'pip install esptool' },
      { name: 'platformio',  installed: false, installHint: 'pip install platformio' },
      { name: 'openocd',     installed: false, installHint: 'sudo apt install openocd' },
    ],
    commands: [
      { cmd: 'sword lab arduino board-list',                              desc: 'List connected boards' },
      { cmd: 'sword lab arduino compile --sketch ./sketch --fqbn arduino:avr:uno', desc: 'Compile sketch' },
      { cmd: 'sword lab esptool chip-info --port /dev/ttyUSB0',          desc: 'Read ESP32 chip info' },
      { cmd: 'sword lab serial list-ports',                               desc: 'List serial ports' },
    ],
  },
  {
    id: 'robotics', label: 'Robotics / ROS 2', icon: Bot,
    tools: [
      { name: 'ros2',   installed: true },
      { name: 'colcon', installed: false, installHint: 'pip install colcon-common-extensions' },
      { name: 'gazebo', installed: false, installHint: 'sudo apt install ros-$ROS_DISTRO-gazebo-ros' },
    ],
    commands: [
      { cmd: 'sword lab ros2 doctor',           desc: 'Check ROS 2 environment health' },
      { cmd: 'sword lab ros2 node-list',        desc: 'List active nodes' },
      { cmd: 'sword lab ros2 topic-list --types true', desc: 'List topics with types' },
    ],
  },
  {
    id: 'cad', label: 'CAD / 3D', icon: Box,
    tools: [
      { name: 'freecad',  version: '1.1.4', installed: true },
      { name: 'openscad', installed: false, installHint: 'sudo apt install openscad' },
    ],
    commands: [
      { cmd: 'sword lab freecad info',                                      desc: 'Check FreeCAD version' },
      { cmd: 'sword lab freecad open-info --file model.FCStd',              desc: 'List objects in a model' },
      { cmd: 'sword lab freecad export-step --file model.FCStd',            desc: 'Export to STEP' },
    ],
  },
]

export default function EngineeringLabPage() {
  return (
    <div>
      <PageHeader
        title="Engineering Lab"
        description="KiCad, Arduino, esptool, ngspice, ROS 2, FreeCAD, and serial port tools."
      />

      {/* Quick status */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {LAB_SECTIONS.map(s => {
          const ready = s.tools.filter(t => t.installed).length
          return (
            <div key={s.id} className="rounded-md border border-border p-3 space-y-1.5">
              <div className="flex items-center gap-2">
                <s.icon className="h-3.5 w-3.5 text-[var(--signal)]" />
                <span className="font-mono text-xs font-medium">{s.label}</span>
              </div>
              <p className="font-mono text-[0.65rem] text-muted-foreground">{ready}/{s.tools.length} tools ready</p>
            </div>
          )
        })}
      </div>

      <div className="space-y-8">
        {LAB_SECTIONS.map(section => (
          <section key={section.id} className="space-y-4">
            <div className="flex items-center gap-2">
              <section.icon className="h-4 w-4 text-[var(--signal)]" />
              <h2 className="font-mono text-sm font-medium">{section.label}</h2>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {/* Tool list */}
              <div className="space-y-1.5">
                <p className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground">Tools</p>
                {section.tools.map(t => (
                  <div key={t.name} className="flex items-center gap-2 rounded-md border border-border px-3 py-2">
                    <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${t.installed ? 'bg-[var(--signal)]' : 'bg-muted-foreground/30'}`} />
                    <span className="font-mono text-xs">{t.name}</span>
                    {t.version && <span className="font-mono text-[0.6rem] text-muted-foreground">{t.version}</span>}
                    {!t.installed && t.installHint && (
                      <code className="ml-auto font-mono text-[0.6rem] text-muted-foreground/60">{t.installHint}</code>
                    )}
                    {!t.installed && !t.installHint && (
                      <span className="ml-auto font-mono text-[0.6rem] text-muted-foreground/50">not installed</span>
                    )}
                  </div>
                ))}
              </div>

              {/* Commands */}
              <div className="space-y-1.5">
                <p className="font-mono text-[0.65rem] uppercase tracking-widest text-muted-foreground">CLI commands</p>
                {section.commands.map((c, i) => (
                  <div key={i} className="rounded-md border border-border px-3 py-2 space-y-0.5">
                    <code className="block font-mono text-[0.65rem] text-[var(--signal)]">{c.cmd}</code>
                    <p className="font-mono text-[0.6rem] text-muted-foreground">{c.desc}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ))}

        {/* Run via agent */}
        <section className="rounded-md border border-dashed border-border p-5 space-y-2">
          <div className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-muted-foreground" />
            <p className="font-mono text-xs font-medium">Use tools naturally in the agent</p>
          </div>
          <p className="font-mono text-xs text-muted-foreground">
            In the Workbench or terminal, describe what you need and the agent selects and runs the right tool:
          </p>
          <code className="block font-mono text-xs text-[var(--signal)]">
            &ldquo;Run DRC on my PCB and tell me what violations exist&rdquo;
          </code>
          <code className="block font-mono text-xs text-[var(--signal)]">
            &ldquo;What boards are connected to my machine right now?&rdquo;
          </code>
          <code className="block font-mono text-xs text-[var(--signal)]">
            &ldquo;Check the ROS 2 environment and list active nodes&rdquo;
          </code>
          <p className="font-mono text-xs text-muted-foreground">
            Switch to embedded mode first: <code className="text-[var(--signal)]">/mode embedded</code>
          </p>
        </section>
      </div>
    </div>
  )
}
