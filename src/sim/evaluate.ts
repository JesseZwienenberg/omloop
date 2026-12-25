import type { Design, Ports } from './design';
import { compile } from './design';
import type { Net } from './net';
import { DT, Run } from './run';
import type { Body, EventSpec, FailCause, Group, OrganKind, OrganSpec } from './types';

/** One playable challenge, independent of where it came from: campaign, endless, daily or sandbox. */
export interface Task {
  ports: Ports;
  organs: OrganSpec[];
  body: Body;
  ev: EventSpec;
  goals: { organ: OrganKind; min: number }[];
  valves: Group[];
  slots: number;
  limit: number;
}

export interface Result {
  finished: boolean;
  /** Finished within the limit with every goal met. */
  completed: boolean;
  fail: FailCause | null;
  progress: number;
  /** Event seconds. */
  time: number;
  /** Heart work in kJ. */
  energy: number;
  /** Blood held by the vessels, mL. */
  vol: number;
  goals: number[];
}

export function resultOf(run: Run, task: Task): Result {
  const goals = task.goals.map((g) => {
    let m = 1;
    task.organs.forEach((o, i) => {
      if (o.kind === g.organ) m = Math.min(m, run.averageSat(i));
    });
    return m;
  });
  const time = run.eventTime;
  return {
    finished: run.finished, fail: run.fail, progress: run.progress, time, energy: run.energy / 1000,
    vol: run.net.vesselVolume * 1000, goals,
    completed: run.finished && time <= task.limit && task.goals.every((g, i) => goals[i]! >= g.min),
  };
}

export function evaluate(task: Task, d: Design, seed = 1, dt = DT, net: Net = compile(d, task.ports, task.organs, task.body)): Result {
  const run = new Run(net, task.ev, { plan: d.plan, rules: d.rules, seed, dt });
  // four times the limit is long enough to know that a design does not work
  return resultOf(run.finish((task.limit * 4) / task.ev.timeScale), task);
}
