import chalk from 'chalk';

let isTUI = false;
let currentText = '';
let interval = null;
let frame = 0;
const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let isThinking = false;

function draw() {
  if (!isTUI || !process.stderr.isTTY) return;
  const rows = process.stderr.rows;
  const cols = process.stderr.columns;
  if (!rows || !cols) return;
  
  const spinner = isThinking ? chalk.hex('#60A5FA')(frames[frame % frames.length]) + ' ' : '';
  const text = ` ${spinner}${currentText} `;
  // pad to full width
  const visibleLength = text.replace(/\x1B\[\d+m/g, '').length;
  const padded = text + ' '.repeat(Math.max(0, cols - visibleLength));
  
  // Save cursor, go to bottom line, print, restore
  process.stderr.write(`\x1b7\x1b[${rows};1H\x1b[2K${chalk.bgHex('#101B2E').hex('#F8FAFC')(padded)}\x1b[0m\x1b8`);
}

export function initBottomBar() {
  if (!process.stderr.isTTY) return;
  isTUI = true;
  const rows = process.stderr.rows;
  process.stderr.write(`\x1b[1;${rows - 1}r`); // Reserve bottom line
  
  process.stderr.on('resize', () => {
    if (!isTUI) return;
    const r = process.stderr.rows;
    process.stderr.write(`\x1b[1;${r - 1}r`);
    draw();
  });
  
  interval = setInterval(() => {
    if (isThinking) {
      frame++;
      draw();
    }
  }, 80);
}

export function setBottomBar(text, thinking = false) {
  currentText = text;
  isThinking = thinking;
  draw();
}

export function destroyBottomBar() {
  if (!isTUI) return;
  isTUI = false;
  if (interval) clearInterval(interval);
  if (process.stderr.isTTY) {
    const rows = process.stderr.rows;
    process.stderr.write(`\x1b[r\x1b[${rows};1H\x1b[2K`); // Reset scroll region and clear bottom line
  }
}

// Ensure cleanup on exit
process.on('exit', destroyBottomBar);
process.on('SIGINT', () => {
  destroyBottomBar();
  process.exit(0);
});
