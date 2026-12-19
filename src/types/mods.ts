export interface ModSettings {
  wheelieControl: boolean; // Anti-loop stabilization at targetAngleDeg
  easyWheelie: boolean; // Extra front lift torque for easy wheelies
  wheelieTargetDeg: number; // 35..65 deg balance point
  powerBoostMult: number; // 1.0..3.0x engine torque/power
  cashBoostMult: number; // 1.0..10.0x wheelie/speed earnings
}

export const DEFAULT_MOD_SETTINGS: ModSettings = {
  wheelieControl: false,
  easyWheelie: false,
  wheelieTargetDeg: 54,
  powerBoostMult: 1.0,
  cashBoostMult: 1.0,
};

const MOD_CODE = '190708';

export function verifyModCode(input: string): boolean {
  return input.trim() === MOD_CODE;
}
