/** In-process control surface consumed by the active graceful-exit coordinator. Never exposes credentials or argv. */
export const ADVISOR_EXIT_CONTROL_KEY = Symbol.for('dsh.advisor-orchestrator.exit-control.v1');
export function registerAdvisorExitControl(control) { if (!control || typeof control !== 'object') throw new TypeError('control object required'); globalThis[ADVISOR_EXIT_CONTROL_KEY] = control; return () => { if (globalThis[ADVISOR_EXIT_CONTROL_KEY] === control) delete globalThis[ADVISOR_EXIT_CONTROL_KEY]; }; }
export function getAdvisorExitControl() { return globalThis[ADVISOR_EXIT_CONTROL_KEY] ?? null; }
