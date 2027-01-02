export interface BikeTuning {
  /** Metres per second squared, before the engine runs out of power. */
  maxDrive: number;
  /** Watts per kilogram. */
  power: number;
  airDrag: number;
  rollingDrag: number;
  /** Metres per second squared with the throttle shut at the limiter. */
  engineBrake: number;
  /** Road speed at the limiter in each gear, shortest first. */
  gearSpeeds: readonly number[];
  /** A scooter gearbox slides between its shortest and longest gear instead of shifting. */
  hasSteplessGearbox: boolean;
  /** Set on a bicycle, which has gears but no clutch. */
  isPedalled?: true;
  /** Set on a bike with an electric motor, which turns with the wheel. Its one gear is the road speed at which the motor is spent. */
  isElectric?: true;
  /** Share of extra push from a rider who stands on the pedals, until they are out of breath. */
  sprint?: number;
  /** Idle divided by the limiter, which ties engine speed to road speed in a gear. */
  idleShare: number;
  /** Below this road speed the clutch opens. */
  clutchSpeed: number;
  /** Metres per second squared at full lever. */
  frontBrake: number;
  rearBrake: number;
  /** How many times more heat the brakes take than those of a road bike, as carbon ones do. 1 without it. */
  brakeHeatRoom?: number;
  /** Set on a race bike whose engine eases off in a dry bend, before the rear tyre slides. */
  hasTractionControl?: true;
  tyreGrip: number;
  maxLean: number;
  /** Radians per second, how fast the bike answers the bars. */
  leanResponse: number;
  wheelbase: number;
  /** Centre of mass height divided by wheelbase. */
  massHeightRatio: number;
  suspensionStiffness: number;
  suspensionDamping: number;
  /** Metres of travel per m/s² of load shift. */
  suspensionTravel: number;
  /** Radians per second the front rises at full throttle, and drops with the throttle shut. */
  wheelieRise: number;
  wheelieFall: number;
  /** Radians past which the bike falls over backwards. */
  wheelieLimit: number;
  /** Share of the road's bend that is steered for the rider. */
  bendAssist: number;
}
