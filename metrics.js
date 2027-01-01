// Lightweight, optional system metrics for the UI and TUI. No platform-specific dependency.
'use strict';
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
let previousCpu = null, cachedAt = 0, cached = null;
function cpuTimes() {
  let idle = 0, total = 0;
  for (const c of os.cpus()) for (const [k, v] of Object.entries(c.times)) { total += v; if (k === 'idle') idle += v; }
  return { idle, total };
}
function cpuPercent() {
  const now = cpuTimes(), old = previousCpu; previousCpu = now;
  if (!old) return null;
  const total = now.total - old.total, idle = now.idle - old.idle;
  return total > 0 ? Math.max(0, Math.min(100, Math.round((1 - idle / total) * 100))) : null;
}
function command(file, args, timeout = 1400) {
  return new Promise(resolve => execFile(file, args, { timeout, windowsHide: true, maxBuffer: 128 * 1024 }, (err, stdout) => resolve(err ? '' : String(stdout || '').trim())));
}
async function gpuMetrics() {
  const out = await command('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total', '--format=csv,noheader,nounits']);
  if (out) {
    const [name, util, used, total] = out.split(/\r?\n/, 1)[0].split(',').map(x => x.trim());
    const values = [Number(util), Number(used), Number(total)];
    if (values.every(Number.isFinite)) return { vendor: 'NVIDIA', name, utilization: values[0], memoryUsedMiB: values[1], memoryTotalMiB: values[2] };
  }
  if (process.platform === 'linux') {
    try {
      const drm='/sys/class/drm';
      for (const card of fs.readdirSync(drm).filter(x=>/^card[0-9]+$/.test(x))) {
        const dev=path.join(drm,card,'device');
        const readNum=n=>{try{return Number(fs.readFileSync(path.join(dev,n),'utf8').trim());}catch{return null;}};
        const used=readNum('mem_info_vram_used'), total=readNum('mem_info_vram_total'), util=readNum('gpu_busy_percent');
        if(Number.isFinite(used)&&Number.isFinite(total)&&total>0) return {vendor:'DRM',name:card,utilization:Number.isFinite(util)?util:null,memoryUsedMiB:Math.round(used/1048576),memoryTotalMiB:Math.round(total/1048576)};
      }
    } catch {}
  }
  return null;
}
async function read({ includeGpu = true } = {}) {
  if (cached && Date.now() - cachedAt < 1800 && includeGpu) return cached;
  const total = os.totalmem(), free = os.freemem(), sample = {
    cpu: cpuPercent(),
    memory: { total, used: Math.max(0, total - free), free, percent: total ? Math.round((total - free) / total * 100) : 0 },
    uptime: os.uptime(), platform: process.platform,
    gpu: includeGpu ? await gpuMetrics() : null,
  };
  if (includeGpu) { cached = sample; cachedAt = Date.now(); }
  return sample;
}
module.exports = { read };
