// Project availability snapshot from stsandruw/learn-build-robot@11a276babc30fdf41bd6508daf777b11b2aaeee7.
// Matches project overview mode logic; variants with the same project ID share a milestone.
// Reference-only building material is not counted as a completed physical model.
const PROJECTS = {
  "acceleration-car": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "caged-bird": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "funny-cat": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "ferocious-snake": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "shy-penguin": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "sled-dog": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "big-head-robot": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "bird": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "first-robot-model": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "house": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "rex-robot": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "sled": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "spider": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "spongebob": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "wali-robot": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "clock": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "drawing-board": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "hello-world": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "mechanical-masks": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "primitive-robot": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "athlete": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "basic-programming": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "drummer-robot": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "propeller-aircraft": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "sailboat": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "the-lawn-mower": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "car": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "dynamic-screen": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "pendulum-ride": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "rotating-flying-chair": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "skating": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "the-windmill-kingdom": {
    "level": 1,
    "learning": true,
    "building": null
  },
  "crawl-slowly-basic": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "crawl-slowly-optimized": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "mechanical-arm": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "shock-absorber": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "blinking-robot": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "color-changing-light": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "corridor-lamp": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "help-light": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "lighthouse": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "little-stars": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "traffic-light-signal": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "dart": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "responder": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "wiper": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "gyro-transmitter": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "motorcycle": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "pull-back-car": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "hand-cranking-giant-stride": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "hermit-crab": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "little-owl": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "oscillating-fan": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "pocket-pistol": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "pullback-bicycle": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "rotating-coffee-cup": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "balanced-bird": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "dancing-music-box": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "hand-cranking-fan": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "old-fashioned-telephone": {
    "level": 1,
    "learning": true,
    "building": "manual"
  },
  "level-2-axe-robot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-batting-robot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-fan-robot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-pirate-ship": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-push-ups": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-rotating-flying-chair": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-throwing-robot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-bee": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-chimpanzees": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-mechanical-dog": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-scaling-ladder": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-tower-crane": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-crane": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-fare-gate": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-forklift": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-hammer-robot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-lucky-turntable": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-tightrope-walk": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-manual-flashlight": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-jumping-machine": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-dung-beetle": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-mobile-shot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-rolling-shutter": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-track-rickshaw": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-car-steering": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-cliff-walk": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-ferris-wheel": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-round-trip-transportation": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-shift-gears": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-bridge": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-mechanisms-simulators-crane": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-door": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-double-beam-crane": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-gearbox": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-hand-crank": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-spinning-bike": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-swing": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-treadmill": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-animal-trap": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-headlights": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-battery-robot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-walking-robot": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-led-scrolling-screen": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-led-signboard": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-harp": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-helicopter": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-lifting-door": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-teeterboard": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-four-wheel-drive": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-pedal-waterwheel": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-tank": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-see-saw-v1": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-see-saw-v2": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-tongs": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-reverse-parking": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-smart-window": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-spirograph": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-automatic-window": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-robot-war": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-2-the-treadmill": {
    "level": 2,
    "learning": true,
    "building": "manual"
  },
  "level-3-clip-robot": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-cycle-sport-basic": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-cycle-sport-optimized": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-automatic-seesaw": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-security-door": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-smart-door": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-following-robot": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-obstacle-avoidance-robot-1": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-sunflower": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-electric-bulldozer": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-electric-fan-characters-structures": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-safe": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-smart-trash-bin": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-lifting-maintenance-vehicle": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-automated-guided-vehicle": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-race-walking-basic": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-race-walking-optimized": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-race-walking-optimized-ratchet": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-bumper-car-foundational-robots": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-disinfection-lamp": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-light-sensitive-curtains": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-bumper-car-interactive-mechanisms": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-anti-fall-robot": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-automatic-door": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-juicer-machine": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-washing-machine": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-electronic-scale": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-gyro-transmitter": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-electric-fan-mechanisms-and-concepts": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-biting-monster": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-electric-gyro-launcher": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-responder": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-electric-guitar": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-music-box": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-music-doorbell": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-smart-audio": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-sonometer": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-sound-level-meter": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-f1-racing-car": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-long-lived-turtle": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-super-trajectory-robot-1": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-stag-beetle": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-line-patrol-car": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-money-detector": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-parking-gate": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-blood-bank-centrifuge": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-fire-ladder": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-sign": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-drawbridge": {
    "level": 3,
    "learning": true,
    "building": null
  },
  "level-3-lunar-rover": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-3-flashlight-sensor": {
    "level": 3,
    "learning": true,
    "building": "manual"
  },
  "level-4-warrior-with-claws": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-drop-proof-robot": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-super-trajectory-robot-2": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-personal-bodyguard": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-scan-to-open-the-gate": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-smart-curtain": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-tag-recognition": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-guide-dogs": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-keeping-distance": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-laser-rangefinder": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-magnetically-controlled-door": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-obstacle-avoidance-in-snow": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-obstacle-avoidance-robot-2": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-probe-vehicle": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-radar-vehicle": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-nocturnal-beetle": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-a-timid-mouse": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-elf-in-the-tree": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-parts-sorter": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-swimming-plesiosaur": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-tail-wagging-stegosaurus": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-architectural-design": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-card-machine": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-dancing-robot": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-skiing-robot": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-vending-machine": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-induction-desk-lamp": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-scorpion": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-smart-luggage": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-telegraph-machine": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-voice-control": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-basketball-shooting-machine": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-obstacle-avoidance-robot": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-reaction-tester": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-tumbler": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-safe-box": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-biped-robot": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-horizontal-bar": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-oscillating-fan": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-spinning-cups": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-telegraph": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-turbo-drop": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-obstacle-avoiding-scorpion": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-card-reader": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-password-box": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-energy-detector": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-ranging-robot": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-back-up-buzzer": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-counting-system": {
    "level": 4,
    "learning": true,
    "building": "reference"
  },
  "level-4-acoustic-control-lamp": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-electric-piano": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-smart-speaker": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-dangerous-assassin": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-lucky-cat": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-remote-control-car": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-4-transformer-robot": {
    "level": 4,
    "learning": true,
    "building": "manual"
  },
  "level-5-curling-game": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-drawing-machine": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-firefly": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-goalkeeper": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-spanish-bullfight": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-the-warrior": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-super-trajectory-robot-3": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-5-super-trajectory-robot-4": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-5-tracking-car": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-5-face-tracking": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-5-magnetic-anti-theft-cabinet": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-please-scan-to-ride": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-smart-cash-register": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-autonomous-driving": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-5-smart-guiding-car": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-lucky-prize-wheel": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-oil-pumping-unit": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-swinging-shark": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-music-box": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-5-remote-control-car": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-runner": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-welcome-sign": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-car-lights": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-direction-indicator": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-magnetic-object-finder": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-passenger-counter": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-big-pendulum": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-chairoplane": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-crack-shot": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-kiddie-ride": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-machine-gun": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-revolving-door": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-smart-turnstile": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-top-scorer": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-clothes-dryer": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-remote-control-fan": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-rescue-robot": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-traffic-signs": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-5-barometric-sensor": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-car-speed-detector": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-facial-recognition-time-clock": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-traffic-robot": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-swing-with-rhythm": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-voice-control-snail": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-voice-control-vehicle": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-hexapod-robot": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-light-chasing-car": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-shopping-guide-robot": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-voice-controlled-frog": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-wind-up-car": {
    "level": 5,
    "learning": true,
    "building": "manual"
  },
  "level-5-super-patrol-car": {
    "level": 5,
    "learning": true,
    "building": "reference"
  },
  "level-6-gorilla": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-picture-projector": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-the-flapping-pterosaur": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-code-scanning-gate": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-intelligent-passing-light": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-gesture-commanding-car": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-matador": {
    "level": 6,
    "learning": true,
    "building": "reference"
  },
  "level-6-regional-weather-station": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-super-scorpion": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-clown": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-accurate-shooting": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-dancing-robot": {
    "level": 6,
    "learning": true,
    "building": "reference"
  },
  "level-6-digital-countdown": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-red-light-warning-device": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-smart-flashlight": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-traffic-lights-display": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-finger-guessing-robot": {
    "level": 6,
    "learning": true,
    "building": "reference"
  },
  "level-6-pinball-machine": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-smart-fan": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-the-interesting-rotor": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-combination-lock": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-gibbon": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-pay-by-card": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-product-search": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-punch-hard": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-rc-airplane": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-ring-toss-game": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-robotic-arm": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-vending-machine": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-autonomous-driving": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-minesweeper-robot": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-remote-control-lift": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-saluting-robot": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-smart-electric-drill": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-altimeter": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-high-temperature-alarm": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-intelligent-sorting-machine": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-parcel-sorting-machine": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-ball-tracking": {
    "level": 6,
    "learning": true,
    "building": "reference"
  },
  "level-6-colorblind-assistant-robot": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-rock-paper-scissors-robot": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-smart-camera": {
    "level": 6,
    "learning": true,
    "building": "manual"
  },
  "level-6-tricycle": {
    "level": 6,
    "learning": true,
    "building": "manual"
  }
};
export function getCurriculumProject(id) {
  return Object.prototype.hasOwnProperty.call(PROJECTS, id) ? PROJECTS[id] : null;
}

export function getCurriculumProjects(level) {
  return Object.entries(PROJECTS).filter(([, project]) => project.level === level)
    .map(([projectId, project]) => ({ projectId, ...project }));
}
