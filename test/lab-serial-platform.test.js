import test from 'node:test';
import assert from 'node:assert/strict';
import { discoverPorts } from '../cli/lab/serial.js';

test('Linux serial discovery includes ttyUSB, ttyACM, ttyS and udev stable IDs', async () => {
  const result = await discoverPorts({
    platform: 'linux',
    readdir: path => path === '/dev'
      ? ['ttyUSB0', 'ttyACM1', 'ttyS2', 'null', 'cu.usbserial']
      : ['usb-Adapter_A'],
    exists: path => path === '/dev/serial/by-id',
  });
  assert.deepEqual(result, [
    { path: '/dev/ttyUSB0' },
    { path: '/dev/ttyACM1' },
    { path: '/dev/ttyS2' },
    { path: '/dev/serial/by-id/usb-Adapter_A', symlink: true },
  ]);
});

test('macOS serial discovery uses cu.* and tty.* device names', async () => {
  const result = await discoverPorts({
    platform: 'darwin',
    readdir: () => ['cu.usbserial-110', 'tty.usbserial-110', 'disk2', 'ttyUSB0'],
  });
  assert.deepEqual(result, [
    { path: '/dev/cu.usbserial-110' },
    { path: '/dev/tty.usbserial-110' },
  ]);
});

test('Windows serial discovery parses native Win32_SerialPort results', async () => {
  let script = '';
  const result = await discoverPorts({
    platform: 'win32',
    powershell: async value => {
      script = value;
      return {
        available: true,
        exitCode: 0,
        stdout: JSON.stringify([
          { DeviceID: 'COM3', Name: 'USB Serial Device (COM3)', PNPDeviceID: 'USB\\VID_1234' },
          { DeviceID: 'LPT1', Name: 'Printer' },
        ]),
      };
    },
  });
  assert.match(script, /Get-CimInstance Win32_SerialPort/);
  assert.deepEqual(result, [{
    path: 'COM3',
    name: 'USB Serial Device (COM3)',
    description: null,
    pnpId: 'USB\\VID_1234',
  }]);
});

test('Windows discovery returns an empty list when PowerShell cannot query devices', async () => {
  const result = await discoverPorts({
    platform: 'win32',
    powershell: async () => ({ available: false, exitCode: 127, stdout: '', stderr: 'not found' }),
  });
  assert.deepEqual(result, []);
});
