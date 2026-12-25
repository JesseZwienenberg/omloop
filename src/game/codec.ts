import type { Design, DVessel, Ports } from '../sim/design';
import type { Group, OrganKind, Rule, Sensor } from '../sim/types';

const GROUPS: Group[] = ['legs', 'arms', 'torso', 'gut', 'liver', 'skin'];
const SENSORS: Sensor[] = ['pressure', 'oxygen', 'temp', 'lactate', 'heart', 'phase'];
const KINDS: OrganKind[] = ['brain', 'cor', 'leg', 'arm', 'torso', 'gut', 'liver', 'skin'];

/**
 * A network as a short code: a compact text packed to bytes and written in base64url.
 * Positions are kept to 0.5 cm, which changes lengths by far less than one size step.
 */
export function encodeDesign(d: Design): string {
  const names = [...new Set(d.vessels.flatMap((v) => [v.a, v.b]))];
  const q = (x: number): number => Math.round(x * 2);
  const nodes = names.map((n) => (d.nodes[n] ? `${q(d.nodes[n]![0])},${q(d.nodes[n]![1])}` : n)).join('|');
  const vessels = d.vessels.map((v) => `${names.indexOf(v.a)},${names.indexOf(v.b)},${v.kind}${v.size}${v.pts.map((p) => `,${q(p[0])},${q(p[1])}`).join('')}`).join('|');
  const plan = Object.entries(d.plan).map(([id, p]) => id + ':' + Object.entries(p).map(([g, x]) => `${GROUPS.indexOf(g as Group)}=${Math.round(x * 100)}`).join(',')).join('|');
  const rules = d.rules.map((r) => [
    SENSORS.indexOf(r.sensor), r.organ ? KINDS.indexOf(r.organ) : '', r.cmp === 'above' ? 1 : 0, r.value,
    r.act.kind === 'valve' ? `v${GROUPS.indexOf(r.act.group)}` : 'h', r.act.kind === 'valve' ? Math.round(r.act.to * 100) : r.act.shift, r.until ?? 'x',
  ].join(',')).join('|');
  const text = [nodes, vessels, plan, rules].join('~');
  const bytes = new TextEncoder().encode(text);
  let sum = 0;
  for (const b of bytes) sum = (sum * 31 + b) & 0xffff;
  let bin = String.fromCharCode(1, sum >> 8, sum & 255);
  for (const b of bytes) bin += String.fromCharCode(b);
  return 'OM' + btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Returns null when the code is damaged or names an organ this body does not have. */
export function decodeDesign(code: string, ports: Ports): Design | null {
  try {
    const t = code.trim().replace(/\s+/g, '');
    if (!t.startsWith('OM')) return null;
    const bin = atob(t.slice(2).replaceAll('-', '+').replaceAll('_', '/'));
    if (bin.charCodeAt(0) !== 1) return null;
    const bytes = Uint8Array.from(bin.slice(3), (c) => c.charCodeAt(0));
    let sum = 0;
    for (const b of bytes) sum = (sum * 31 + b) & 0xffff;
    if (sum !== ((bin.charCodeAt(1) << 8) | bin.charCodeAt(2))) return null;
    const [nodes = '', vessels = '', plan = '', rules = ''] = new TextDecoder().decode(bytes).split('~');
    const d: Design = { nodes: {}, vessels: [], plan: {}, rules: [], next: 1 };
    const names = nodes.split('|').filter(Boolean).map((n) => {
      if (n in ports) return n;
      const m = /^(-?\d+),(-?\d+)$/.exec(n);
      if (!m) return '';
      const id = 'j' + d.next++;
      d.nodes[id] = [Number(m[1]) / 2, Number(m[2]) / 2];
      return id;
    });
    for (const s of vessels.split('|').filter(Boolean)) {
      const f = s.split(',');
      const a = names[Number(f[0])];
      const b = names[Number(f[1])];
      const m = /^([av])([1-9])$/.exec(f[2] ?? '');
      if (!a || !b || !m) continue; // an organ that is missing here: drop its vessels
      const pts: DVessel['pts'] = [];
      for (let i = 3; i + 1 < f.length; i += 2) pts.push([Number(f[i]) / 2, Number(f[i + 1]) / 2]);
      if (pts.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) return null;
      d.vessels.push({ id: 'v' + d.next++, a, b, kind: m[1] as 'a' | 'v', size: Number(m[2]), pts });
    }
    for (const s of plan.split('|').filter(Boolean)) {
      const [id, rest = ''] = s.split(':');
      const p: Partial<Record<Group, number>> = {};
      for (const kv of rest.split(',').filter(Boolean)) {
        const [g, x] = kv.split('=').map(Number);
        const group = GROUPS[g!];
        if (group) p[group] = Math.min(1, Math.max(0, x! / 100));
      }
      d.plan[id!] = p;
    }
    for (const s of rules.split('|').filter(Boolean)) {
      const [a, o, c, v, act, to, until] = s.split(',');
      const sensor = SENSORS[Number(a)];
      if (!sensor || !act) return null;
      const r: Rule = {
        sensor, cmp: c === '1' ? 'above' : 'below', value: Number(v), until: until === 'x' ? null : Number(until),
        act: act === 'h' ? { kind: 'heart', shift: Number(to) } : { kind: 'valve', group: GROUPS[Number(act.slice(1))]!, to: Number(to) / 100 },
      };
      if (o) r.organ = KINDS[Number(o)]!;
      d.rules.push(r);
    }
    for (const n of Object.keys(d.nodes)) if (!d.vessels.some((v) => v.a === n || v.b === n)) delete d.nodes[n];
    return d;
  } catch {
    return null;
  }
}
