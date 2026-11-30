import { maxRate } from './machine.js';

const mixLevel = (speed, fullSpeed) => Math.min(1, Math.max(0, (Math.abs(speed) - 0.5) / fullSpeed));

export function createMachineAudio(context) {
  const motorWave = context.createPeriodicWave(
    new Float32Array(5), new Float32Array([0, 1, 0.36, 0.13, 0.07]),
  );

  function gain(level, destination = context.destination) {
    const node = context.createGain();
    node.gain.value = level;
    node.connect(destination);
    return node;
  }

  function motor(pitch) {
    const output = gain(0);
    const oscillator = context.createOscillator();
    oscillator.setPeriodicWave(motorWave);
    oscillator.frequency.value = pitch;
    oscillator.connect(output);
    oscillator.start();
    return { frequency: oscillator.frequency, level: output.gain };
  }

  // Share the noise source across the filtered airflow, holder slide, and latch transients.
  const noise = context.createBuffer(1, context.sampleRate * 3, context.sampleRate);
  const samples = noise.getChannelData(0);
  let low = 0;
  for (let i = 0; i < samples.length; i++) {
    const white = Math.random() * 2 - 1;
    low = 0.8 * low + 0.2 * white;
    samples[i] = 0.5 * white + 0.5 * low;
  }

  function band(type, frequency, q, destination) {
    const filter = context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    filter.connect(destination);
    return filter;
  }

  function noiseLoop(frequency, q, offset, { low, high } = {}) {
    const output = gain(0);
    let destination = output;
    if (high) destination = band('lowpass', high, 0, destination);
    if (low) destination = band('highpass', low, 0, destination);
    const filter = band('bandpass', frequency, q, destination);
    const source = context.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.connect(filter);
    source.start(0, offset);
    return { frequency: filter.frequency, level: output.gain };
  }

  const x = motor(65);
  const y = motor(65);
  const air = noiseLoop(1110, 2.4, 0, { low: 760, high: 1550 });
  const tube = noiseLoop(1780, 3.1, .73, { low: 1260, high: 1960 });
  const slide = noiseLoop(430, 1.45, 1.4, { low: 240, high: 780 });
  const targets = new Map();

  function ease(param, value, response = 0.035) {
    if (targets.get(param) === value) return;
    targets.set(param, value);
    param.setTargetAtTime(value, context.currentTime, response);
  }

  return {
    motion(velocity, rackSpeed) {
      const xSpeed = mixLevel(velocity.x, maxRate);
      const ySpeed = mixLevel(velocity.y, maxRate);
      const airSpeed = mixLevel(velocity.z, maxRate);
      const slideSpeed = mixLevel(rackSpeed, 100);
      ease(x.frequency, 65 + xSpeed * 103);
      ease(y.frequency, 65 + ySpeed * 103);
      ease(x.level, 0.067 * Math.sqrt(xSpeed));
      ease(y.level, 0.067 * Math.sqrt(ySpeed) * (1 - 0.54 * slideSpeed));
      if (airSpeed) {
        const flow = (velocity.z < 0 ? 1030 : 1110) + airSpeed * 135;
        ease(air.frequency, flow, 0.05);
        ease(tube.frequency, flow * 1.54, 0.06);
      }
      ease(air.level, 0.065 * airSpeed ** .72, airSpeed ? .055 : .006);
      ease(tube.level, 0.029 * airSpeed ** .8, airSpeed ? .055 : .006);
      if (slideSpeed) ease(slide.frequency, 395 + slideSpeed * 165, 0.022);
      ease(slide.level, 0.063 * slideSpeed ** 0.65, slideSpeed ? 0.026 : 0.009);
    },
    latch(releasing) {
      if (context.state !== 'running') return;
      const at = context.currentTime;
      const shell = gain(0);
      const filter = band('bandpass', releasing ? 1750 : 2180, 0.94, shell);
      const snap = context.createBufferSource();
      snap.buffer = noise;
      snap.connect(filter);
      for (const [delay, level] of [[0, releasing ? 0.40 : 0.49], [0.012, releasing ? 0.20 : 0.14]]) {
        shell.gain.setValueAtTime(0.001, at + delay);
        shell.gain.linearRampToValueAtTime(level, at + delay + 0.001);
        shell.gain.exponentialRampToValueAtTime(0.001, at + delay + 0.009);
      }
      snap.start(at, releasing ? 2.13 : 0.6, 0.028);
      const body = gain(0.001);
      const thunk = context.createOscillator();
      thunk.type = 'triangle';
      thunk.frequency.setValueAtTime(releasing ? 380 : 490, at);
      thunk.frequency.exponentialRampToValueAtTime(releasing ? 180 : 265, at + 0.024);
      body.gain.linearRampToValueAtTime(releasing ? 0.057 : 0.093, at + 0.0025);
      body.gain.exponentialRampToValueAtTime(0.001, at + 0.039);
      thunk.connect(body);
      thunk.start(at);
      thunk.stop(at + 0.040);
    },
  };
}
