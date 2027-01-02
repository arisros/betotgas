---
name: ride-feel
description: Change how the bike rides in Betot Gas, including throttle, front and rear brakes, lean, grip, suspension, crashes and steering input. Use for "it feels heavy", "it slides too much", tuning numbers, or a physics bug.
---

# Ride feel

The game is a relaxed tour on tarmac. A new player should finish the road on a phone without crashing, and a good one should be able to ride it smoothly at speed.

## How it works

The bike lives in road coordinates: `s`, `d`, heading, speed and lean. There is no physics engine. Each step takes the state, the input and the road, and returns the next state. Tuning values live in one object per bike.

## Steps

1. Describe the feeling as something measurable, such as "stopping from 60 km/h takes 25 m".
2. Write that as a test and watch it fail.
3. Change one tuning value or one rule at a time.
4. Run `npm run check` in `client`.
5. Ride it on a real phone, with both tilt and buttons, before calling it done.

## Must stay true

- The same inputs give the same ride. No clock and no randomness in `client/src/sim/ride`.
- Results do not depend on frame rate. Only the fixed 120 Hz step moves the bike.
- Braking and cornering share one grip limit per tyre. A tyre slides as far as it is overloaded, so easing off saves it. A lost tyre makes the bike sway for up to 0.9 s before it falls, and easing off early saves it. A locked front wheel or a hopeless overload drops it at once. The exception is a rear tyre deep in a slide while leaned over: if the rider makes it grip again late in the wobble, the bike highsides. Rolling from gravel, paint or a wet road onto better tarmac never does that by itself.
- Brakes alone never drop a leaned bike on a dry road. The fingers ask only for the grip that cornering leaves, and the bike sits up a little. On a wet road the tyre slides first, and letting go saves it.
- With the gears picked by hand, the engine brakes through the rear tyre. A fitting gear slides a little at most, in a wet bend. A gear that puts the engine past the limiter drags the tyre, and drops a leaned bike. A blip of the throttle on the way down matches the revs, and without it the rear wheel jerks.
- While the bike shifts by itself, a hard stop, hot brakes or braking down a steep hill make it pick a low gear that helps the brakes. It never goes past the limiter, and gentle braking changes nothing.
- A fallen bike slides the way it was going and stops by friction. Its heading is that direction, and `spin` is how far the bike has turned from it.
- The squeal starts before the slide. A rider always hears the limit before falling.
- `maxLean` is where the footrest touches down. Low `maxLean` scrapes before it slides, and low `tyreGrip` slides before it scrapes.
- Bumps hit harder with speed. The road only pushes, so a wheel that is thrown up has less grip until it lands.
- No bump or pothole on a route makes a rider fall who just rides over it.
- Each wheel has the grip of the road under it. The lean limit follows `steadyGripAt`, so paint in the rain and gravel surprise a bike that leans too far.
- Gravel holds an easy lean and half the front brake. It slides under full lean or hard braking.
- Gravel rattles at any speed and never knocks like a pothole.
- Only the feet make the speed negative, never below -1 m/s, and no input produces `NaN`.
