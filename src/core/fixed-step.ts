// Fixed timestep with an accumulator: the simulation always advances in steps of the same size,
// whatever the frame rate. The renderer can interpolate with the returned alpha.
//
// maxSteps bounds the work done in one frame. With 1/60 s steps and 4 steps per frame the game keeps
// real-time speed down to 15 FPS; below that it slows down instead of spiralling (unlike the old
// prototype, which already slowed down below 20 FPS).

export interface FixedStepOptions {
  step?: number;
  maxSteps?: number;
}

export class FixedStep {
  readonly step: number;
  readonly maxSteps: number;
  private acc = 0;
  /** Total simulated time in seconds. */
  time = 0;
  /** Total number of steps run. */
  ticks = 0;

  constructor(options: FixedStepOptions = {}) {
    this.step = options.step ?? 1 / 60;
    this.maxSteps = options.maxSteps ?? 4;
    if (!(this.step > 0)) throw new Error('FixedStep: step must be > 0');
    if (!(this.maxSteps >= 1)) throw new Error('FixedStep: maxSteps must be >= 1');
  }

  /**
   * Adds the real elapsed time and runs `update` once per whole step.
   * Returns the interpolation factor in [0, 1) between the last two states.
   */
  advance(elapsed: number, update: (dt: number) => void): number {
    if (!(elapsed > 0)) return this.acc / this.step;
    this.acc += elapsed;
    let steps = 0;
    while (this.acc >= this.step && steps < this.maxSteps) {
      update(this.step);
      this.acc -= this.step;
      this.time += this.step;
      this.ticks++;
      steps++;
    }
    // Too far behind: drop the backlog rather than trying to catch up forever.
    if (this.acc >= this.step) this.acc = this.acc % this.step;
    return this.acc / this.step;
  }

  reset(): void {
    this.acc = 0;
    this.time = 0;
    this.ticks = 0;
  }
}
