// Matériel de ce PC (carte graphique, processeur, mémoire) pour « Ça tourne sur mon PC ? ».
// Lu localement par Windows (CIM et registre des pilotes) : rien n'est envoyé ailleurs.
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { gpuScore, cpuScore, type Hardware } from '../../shared/compat';

const pexec = promisify(execFile);

const SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
$gpus = @()
foreach ($k in Get-ChildItem 'HKLM:\\SYSTEM\\ControlSet001\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}') {
  $p = Get-ItemProperty $k.PSPath
  if ($p.DriverDesc -and $p.MatchingDeviceId -like 'pci*') {
    $mem = $p.'HardwareInformation.qwMemorySize'
    if (-not $mem) { $mem = $p.'HardwareInformation.MemorySize' }
    if ($mem -is [byte[]]) { $mem = [BitConverter]::ToUInt32($mem, 0) }
    $gpus += [pscustomobject]@{ name = $p.DriverDesc; vram = [double]$mem }
  }
}
if (-not $gpus) {
  foreach ($v in Get-CimInstance Win32_VideoController) {
    if ($v.PNPDeviceID -like 'PCI*') { $gpus += [pscustomobject]@{ name = $v.Name; vram = [double]$v.AdapterRAM } }
  }
}
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
[pscustomobject]@{ gpus = @($gpus); cpu = $cpu.Name; cores = $cpu.NumberOfCores; threads = $cpu.NumberOfLogicalProcessors } | ConvertTo-Json -Depth 4 -Compress
`;

export async function detectHardware(): Promise<Hardware> {
  let info: any = {};
  try {
    const { stdout } = await pexec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], {
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 1_000_000,
    });
    info = JSON.parse(stdout.trim() || '{}');
  } catch {
    /* lecture impossible : on se contente de ce que Node sait */
  }
  const gpus = (Array.isArray(info.gpus) ? info.gpus : info.gpus ? [info.gpus] : [])
    .filter((g: any) => g?.name)
    .map((g: any) => ({ name: String(g.name).trim(), score: gpuScore(String(g.name)) ?? null, vramMb: Math.round((Number(g.vram) || 0) / 1048576) }))
    // la carte la plus puissante (un PC portable a souvent une puce intégrée en plus)
    .sort((a: any, b: any) => (b.score ?? -1) - (a.score ?? -1) || b.vramMb - a.vramMb);
  const cpuName = String(info.cpu || os.cpus()[0]?.model || '').replace(/\s+/g, ' ').trim();
  return {
    gpu: gpus[0] ?? null,
    cpu: cpuName
      ? { name: cpuName, score: cpuScore(cpuName) ?? null, cores: Number(info.cores) || Math.max(1, Math.round(os.cpus().length / 2)), threads: Number(info.threads) || os.cpus().length }
      : null,
    ramMb: Math.round(os.totalmem() / 1048576),
    detectedAt: Date.now(),
  };
}
