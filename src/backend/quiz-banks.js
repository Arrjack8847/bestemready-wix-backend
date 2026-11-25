// Private pilot snapshot from Arrjack8847/learn-build-robot@444ef548d5372ed2baf9de4aa48d02b331869cd3.
const BANKS = {
  "funny-cat": {
    "projectId": "funny-cat",
    "title": "Funny Cat",
    "sourcePdfPath": "public/Level 1/Learning/Biomimicry/Funny cat.pdf",
    "sourcePageCount": 21,
    "questions": [
      {
        "id": "funny-cat-01",
        "topic": "cat-paws",
        "learningSlide": 4,
        "prompt": "Which feature helps real cats walk quietly?",
        "choices": [
          "Large wing feathers",
          "A long tail motor",
          "Rigid metal claws",
          "Thick, elastic paw pads"
        ],
        "correctIndex": 3,
        "explanation": "The slide explains that thick, cushioning paw pads make cats' steps quiet.",
        "hint": "Think about what touches the ground when a cat walks."
      },
      {
        "id": "funny-cat-02",
        "topic": "cat-paws",
        "learningSlide": 5,
        "prompt": "Which robot part represents the cat's soft paws?",
        "choices": [
          "Gears",
          "Tires",
          "Sensor wires",
          "Control screen"
        ],
        "correctIndex": 1,
        "explanation": "The model uses tires to imitate the cat's quieter feet.",
        "hint": "Think of a round rubber part that can cushion contact."
      },
      {
        "id": "funny-cat-03",
        "topic": "leg-motion",
        "learningSlide": 5,
        "prompt": "What mechanism represents a cat's walking leg movement?",
        "choices": [
          "Crank–rocker mechanism",
          "Pulley elevator",
          "Rack-and-pinion steering",
          "Hydraulic piston"
        ],
        "correctIndex": 0,
        "explanation": "The exploration identifies a crank–rocker as the cat leg mechanism.",
        "hint": "Recall the linkage named alongside the cat's paw design."
      },
      {
        "id": "funny-cat-04",
        "topic": "leg-motion",
        "learningSlide": 20,
        "prompt": "Which mechanism did students learn for the kitten's legs?",
        "choices": [
          "Four-wheel steering",
          "Linear belt drive",
          "Crank–rocker",
          "Worm gear reduction"
        ],
        "correctIndex": 2,
        "explanation": "The evaluation specifically recalls the crank–rocker linkage.",
        "hint": "Think about the moving connection used to imitate walking."
      },
      {
        "id": "funny-cat-05",
        "topic": "bevel-gears",
        "learningSlide": 6,
        "prompt": "Which gear type is introduced in the Funny Cat lesson?",
        "choices": [
          "Worm gears",
          "Rack gears",
          "Bevel gears",
          "Internal ring gears"
        ],
        "correctIndex": 2,
        "explanation": "The construction slide explicitly introduces bevel gear transmission.",
        "hint": "Think about gears that can pass rotation between intersecting shafts."
      },
      {
        "id": "funny-cat-06",
        "topic": "bevel-gears",
        "learningSlide": 20,
        "prompt": "What transmission arrangement is mentioned with the bevel gears?",
        "choices": [
          "Intersecting shaft axes",
          "Only shafts on exactly the same line",
          "Only two parallel belts",
          "Only gears that never touch"
        ],
        "correctIndex": 0,
        "explanation": "The evaluation names intersected-axis bevel-gear transmission.",
        "hint": "Compare the orientation of the two shafts."
      },
      {
        "id": "funny-cat-07",
        "topic": "coding",
        "learningSlide": 17,
        "prompt": "What movement sequence does the first programming task request?",
        "choices": [
          "Spin in place only",
          "Move forward, then backward",
          "Move backward continuously",
          "Stop after turning on a light"
        ],
        "correctIndex": 1,
        "explanation": "Task 1 asks the kitten to move forward for a few seconds, then backward.",
        "hint": "Look for the two movement directions in Task 1."
      },
      {
        "id": "funny-cat-08",
        "topic": "coding",
        "learningSlide": 18,
        "prompt": "How many times should the kitten repeat that sequence in Task 2?",
        "choices": [
          "Two",
          "Four",
          "Eight",
          "Six"
        ],
        "correctIndex": 3,
        "explanation": "Task 2 repeats the forward-and-back movement six times.",
        "hint": "Find the repetition count in the second coding task."
      },
      {
        "id": "funny-cat-09",
        "topic": "evaluation",
        "learningSlide": 19,
        "prompt": "What explains why a cat can move with little noise?",
        "choices": [
          "It never touches the ground",
          "Its whiskers absorb all sound",
          "Its claws always remain raised",
          "Cushioning pads on its feet"
        ],
        "correctIndex": 3,
        "explanation": "The evaluation identifies paw pads as the reason for quieter footsteps.",
        "hint": "Recall what softens the impact of each step."
      },
      {
        "id": "funny-cat-10",
        "topic": "evaluation",
        "learningSlide": 21,
        "prompt": "What extra sensor does the project challenge suggest adding?",
        "choices": [
          "Barometric sensor",
          "Compass module",
          "Infrared sensor",
          "Temperature probe"
        ],
        "correctIndex": 2,
        "explanation": "The challenge adds infrared sensing to let the kitten back away from danger.",
        "hint": "Think about detecting an object before the robot touches it."
      }
    ]
  },
  "level-2-the-treadmill": {
    "projectId": "level-2-the-treadmill",
    "title": "The treadmill",
    "sourcePdfPath": "public/Level 2/Learning/Foundational Robots/The treadmill.pdf",
    "sourcePageCount": 18,
    "questions": [
      {
        "id": "tt1",
        "topic": "treadmill-background",
        "learningSlide": 2,
        "prompt": "What allows someone to run on a treadmill while remaining indoors?",
        "choices": [
          "A moving running surface",
          "A railway vehicle",
          "A flying platform",
          "A pulley that lifts the runner"
        ],
        "correctIndex": 0,
        "hint": "Think about the ground under the user's feet.",
        "explanation": "Slide 2 describes treadmill exercise without leaving a building."
      },
      {
        "id": "tt2",
        "topic": "treadmill-background",
        "learningSlide": 3,
        "prompt": "What medical use is described for the first exercise treadmills?",
        "choices": [
          "Diagnosing heart and lung conditions",
          "Testing eyesight",
          "Measuring hearing",
          "Calibrating cameras"
        ],
        "correctIndex": 0,
        "hint": "The original device was used in medicine.",
        "explanation": "Slide 3 describes heart and lung diagnosis."
      },
      {
        "id": "tt3",
        "topic": "chain-drive",
        "learningSlide": 5,
        "prompt": "What connects the driving and driven sprockets in a chain drive?",
        "choices": [
          "Chain",
          "Light beam",
          "Antenna",
          "Water hose"
        ],
        "correctIndex": 0,
        "hint": "The links engage the sprocket teeth.",
        "explanation": "Slide 5 defines chain transmission using a chain."
      },
      {
        "id": "tt4",
        "topic": "chain-drive",
        "learningSlide": 5,
        "prompt": "Which property does the lesson give as a benefit of a chain drive?",
        "choices": [
          "Reliable transmission and accurate average ratio",
          "No connected moving parts",
          "No power transmission",
          "A completely flexible speed ratio"
        ],
        "correctIndex": 0,
        "hint": "Consider a chain positively engaging its sprockets.",
        "explanation": "Slide 5 lists reliability and an accurate average ratio."
      },
      {
        "id": "tt5",
        "topic": "mechanical-structure",
        "learningSlide": 6,
        "prompt": "What provides the moving surface on a treadmill?",
        "choices": [
          "Running belt",
          "Display screen",
          "Touch sensor",
          "Handrail"
        ],
        "correctIndex": 0,
        "hint": "This is what the user steps onto.",
        "explanation": "Slide 6 names the running belt."
      },
      {
        "id": "tt6",
        "topic": "mechanical-structure",
        "learningSlide": 6,
        "prompt": "Which two other components are listed?",
        "choices": [
          "Handrails and display screen",
          "Sail and rudder",
          "Hook and boom",
          "Wings and propellers"
        ],
        "correctIndex": 0,
        "hint": "Think about support for the runner and feedback to them.",
        "explanation": "Slide 6 lists handrails and a display screen."
      },
      {
        "id": "tt7",
        "topic": "hardware-ports",
        "learningSlide": 12,
        "prompt": "Which controller port connects to the treadmill motor?",
        "choices": [
          "Port A",
          "Port B",
          "Port 1",
          "Port 2"
        ],
        "correctIndex": 0,
        "hint": "The motor has a lettered port.",
        "explanation": "Slide 12 connects the motor to Port A."
      },
      {
        "id": "tt8",
        "topic": "hardware-ports",
        "learningSlide": 12,
        "prompt": "Which port connects to the treadmill touch sensor?",
        "choices": [
          "Port 2",
          "Port 1",
          "Port A",
          "Port D"
        ],
        "correctIndex": 0,
        "hint": "The sensor uses a numbered port.",
        "explanation": "Slide 12 connects the touch sensor to Port 2."
      },
      {
        "id": "tt9",
        "topic": "touch-control",
        "learningSlide": 13,
        "prompt": "What happens after the treadmill touch sensor is pressed the first time?",
        "choices": [
          "It starts running",
          "The motor is unplugged",
          "The screen permanently shuts off",
          "The RCU resets"
        ],
        "correctIndex": 0,
        "hint": "The button toggles two states.",
        "explanation": "Slide 13 specifies that the first press starts the treadmill."
      },
      {
        "id": "tt10",
        "topic": "touch-control",
        "learningSlide": 15,
        "prompt": "What should the emotion screen show while the treadmill runs?",
        "choices": [
          "1",
          "0",
          "2",
          "9"
        ],
        "correctIndex": 0,
        "hint": "The display uses one of two digits to indicate state.",
        "explanation": "Slide 15 assigns 1 to running and 0 to stopped."
      }
    ]
  },
  "level-3-automatic-seesaw": {
    "projectId": "level-3-automatic-seesaw",
    "title": "Automatic Seesaw",
    "sourcePdfPath": "public/Level 3/Learning/Automation & Security/Automatic Seesaw/24. Automatic Seesaw.pdf",
    "sourcePageCount": 21,
    "questions": [
      {
        "id": "seesaw-01",
        "topic": "seesaw-use",
        "learningSlide": 4,
        "prompt": "How many people does the lesson describe cooperating on a traditional seesaw?",
        "choices": [
          "Two",
          "One",
          "Four",
          "Ten"
        ],
        "correctIndex": 0,
        "hint": "Think about riders on opposite sides.",
        "explanation": "Slide 4 describes a seesaw game that requires two people."
      },
      {
        "id": "seesaw-02",
        "topic": "seesaw-use",
        "learningSlide": 6,
        "prompt": "What helps riders take turns moving up and down?",
        "choices": [
          "Keeping their feet raised forever",
          "Pushing against the ground with their feet",
          "Removing the central support",
          "Sitting together on one end"
        ],
        "correctIndex": 1,
        "hint": "The lower person pushes to rise.",
        "explanation": "Slide 6 explains that riders push against the ground in turn."
      },
      {
        "id": "seesaw-03",
        "topic": "leverage",
        "learningSlide": 8,
        "prompt": "Which mechanical principle makes a seesaw work?",
        "choices": [
          "Magnetic induction",
          "Light reflection",
          "Leverage",
          "Sound amplification"
        ],
        "correctIndex": 2,
        "hint": "A seesaw is a simple lever.",
        "explanation": "Slide 8 states the seesaw works on the principle of leverage."
      },
      {
        "id": "seesaw-04",
        "topic": "leverage",
        "learningSlide": 8,
        "prompt": "What is one benefit of the lever principle?",
        "choices": [
          "Making objects permanently weightless",
          "Creating fuel",
          "Removing all support points",
          "Helping move heavy objects"
        ],
        "correctIndex": 3,
        "hint": "Think about lifting a heavy load with a lever.",
        "explanation": "Slide 8 says leverage can help people transport heavy objects."
      },
      {
        "id": "seesaw-05",
        "topic": "lever-parts",
        "learningSlide": 10,
        "prompt": "What do we call the support point around which a lever turns?",
        "choices": [
          "Fulcrum",
          "Threshold",
          "Battery port",
          "Encoder"
        ],
        "correctIndex": 0,
        "hint": "The lever rotates around a pivot.",
        "explanation": "Slide 10 names the fulcrum as the pivot point."
      },
      {
        "id": "seesaw-06",
        "topic": "lever-parts",
        "learningSlide": 10,
        "prompt": "How are the power arm and resistance arm described in this model?",
        "choices": [
          "Only one arm exists",
          "Equal in length",
          "Resistance arm is always twice as long",
          "They are separate from the lever"
        ],
        "correctIndex": 1,
        "hint": "The lesson specifies an equal-armed lever.",
        "explanation": "Slide 10 says the model uses equal-length power and resistance arms."
      },
      {
        "id": "seesaw-07",
        "topic": "touch-sensor",
        "learningSlide": 13,
        "prompt": "What triggers the motor rotation in the automatic seesaw?",
        "choices": [
          "A microphone",
          "A color screen",
          "A touch sensor",
          "A light bulb"
        ],
        "correctIndex": 2,
        "hint": "The model detects contact with the table.",
        "explanation": "Slide 13 says contact triggers the touch sensor and then the motor."
      },
      {
        "id": "seesaw-08",
        "topic": "touch-sensor",
        "learningSlide": 13,
        "prompt": "What does the motor do after the touch sensor is triggered?",
        "choices": [
          "Measures temperature",
          "Plays a music file",
          "Keeps the mechanism still",
          "Rotates a connecting rod downward for a kicking action"
        ],
        "correctIndex": 3,
        "hint": "Think about the moving link attached to the motor.",
        "explanation": "Slide 13 describes the rod rotating downward to produce a kicking motion."
      },
      {
        "id": "seesaw-09",
        "topic": "motor-programming",
        "learningSlide": 14,
        "prompt": "Why should the first program avoid setting the motor speed too high?",
        "choices": [
          "To allow normal operation",
          "To stop the sensor detecting contact",
          "To erase the program",
          "To lengthen the lever arm"
        ],
        "correctIndex": 0,
        "hint": "The slide connects sensible speed with proper operation.",
        "explanation": "Slide 14 cautions against too-high motor speed for normal operation."
      },
      {
        "id": "seesaw-10",
        "topic": "motor-programming",
        "learningSlide": 15,
        "prompt": "What change turns kicking into retraction?",
        "choices": [
          "Removing the fulcrum",
          "Reversing motor rotation direction",
          "Changing the table color",
          "Permanently disabling the touch sensor"
        ],
        "correctIndex": 1,
        "hint": "The lesson reverses the moving mechanism.",
        "explanation": "Slide 15 instructs reversing motor direction to switch kicking and retracting."
      }
    ]
  },
  "level-4-architectural-design": {
    "projectId": "level-4-architectural-design",
    "title": "Architectural design",
    "sourcePdfPath": "public/Level 4/Complex Mechanisms & Coordinated Motion/Architectural design/Architectural design.pdf",
    "sourcePageCount": 18,
    "questions": [
      {
        "id": "l4-architecturaldesign-01",
        "topic": "architectural-inspiration",
        "learningSlide": 6,
        "prompt": "What influences the architectural styles of Spain?",
        "choices": [
          "Only one building material",
          "A mix of different cultures",
          "Only modern robots",
          "The number of city roads"
        ],
        "correctIndex": 1,
        "explanation": "Slide 6 describes how different cultures influenced Spanish architecture.",
        "hint": "Think about where design ideas can come from."
      },
      {
        "id": "l4-architecturaldesign-02",
        "topic": "architectural-inspiration",
        "learningSlide": 7,
        "prompt": "What is the Architectural Design robot meant to imitate?",
        "choices": [
          "A racing car",
          "An automatic doorway",
          "A musical instrument",
          "A traditional building style"
        ],
        "correctIndex": 3,
        "explanation": "Slide 7 introduces a model inspired by traditional architecture.",
        "hint": "Remember what real-world object this lesson models."
      },
      {
        "id": "l4-architecturaldesign-03",
        "topic": "support-and-balance",
        "learningSlide": 9,
        "prompt": "Which feature helps a building model stand firmly?",
        "choices": [
          "Good structural support",
          "More decoration",
          "A taller roof",
          "Bright lights"
        ],
        "correctIndex": 0,
        "explanation": "Slide 9 calls for a stable structure with good support and a suitable center of gravity.",
        "hint": "Think about what holds a model up."
      },
      {
        "id": "l4-architecturaldesign-04",
        "topic": "support-and-balance",
        "learningSlide": 12,
        "prompt": "Your building model keeps tipping over. What should you check first?",
        "choices": [
          "Its program title",
          "Its music",
          "Its support and balance",
          "Its color pattern"
        ],
        "correctIndex": 2,
        "explanation": "Slide 12 makes structural stability and correct balance assembly requirements.",
        "hint": "A building should stay upright before you add finishing touches."
      },
      {
        "id": "l4-architecturaldesign-05",
        "topic": "components",
        "learningSlide": 10,
        "prompt": "Which controller is listed for the Architectural Design robot?",
        "choices": [
          "Remote camera",
          "Compass",
          "RCU",
          "Joystick"
        ],
        "correctIndex": 2,
        "explanation": "Slide 10 lists the RCU among the electronic components.",
        "hint": "Look for the component that controls the robot."
      },
      {
        "id": "l4-architecturaldesign-06",
        "topic": "components",
        "learningSlide": 10,
        "prompt": "Which light-related part is included in the lesson's equipment list?",
        "choices": [
          "Colored lights",
          "Flashlight bulb",
          "Reflective mirror",
          "Laser pointer"
        ],
        "correctIndex": 0,
        "explanation": "Slide 10 lists colored lights as an electronic component.",
        "hint": "Think about the parts that can make the model light up."
      },
      {
        "id": "l4-architecturaldesign-07",
        "topic": "color-and-program",
        "learningSlide": 3,
        "prompt": "Which sensor does the lesson say students should learn to use?",
        "choices": [
          "Pressure sensor",
          "Temperature sensor",
          "Sound sensor",
          "Color sensor"
        ],
        "correctIndex": 3,
        "explanation": "Slide 3 explicitly identifies basic color-sensor use as a learning focus.",
        "hint": "Remember the type of information the lesson wants the model to detect."
      },
      {
        "id": "l4-architecturaldesign-08",
        "topic": "color-and-program",
        "learningSlide": 14,
        "prompt": "In the programming sequence, what comes after Start?",
        "choices": [
          "Turn the model upside down",
          "Color detection",
          "Remove the controller",
          "Finish the build"
        ],
        "correctIndex": 1,
        "explanation": "Slide 14 shows the sequence Start, color detection, action, then Stop.",
        "hint": "Follow the order of the programming blocks."
      },
      {
        "id": "l4-architecturaldesign-09",
        "topic": "build-and-debug",
        "learningSlide": 12,
        "prompt": "Besides stability, what should the assembled model match?",
        "choices": [
          "The intended shape",
          "The classroom clock",
          "The music volume",
          "The sensor's serial number"
        ],
        "correctIndex": 0,
        "explanation": "Slide 12 includes matching the intended shape among assembly requirements.",
        "hint": "Compare the result with the design you planned."
      },
      {
        "id": "l4-architecturaldesign-10",
        "topic": "build-and-debug",
        "learningSlide": 15,
        "prompt": "What should you do if the finished Architectural Design robot does not behave as planned?",
        "choices": [
          "Skip the program",
          "Only repaint it",
          "Debug its program",
          "Disconnect every part forever"
        ],
        "correctIndex": 2,
        "explanation": "Slide 15 instructs students to complete program debugging according to the robot's characteristics.",
        "hint": "Think about checking the instructions the robot follows."
      }
    ]
  },
  "level-5-big-pendulum": {
    "projectId": "level-5-big-pendulum",
    "title": "Big Pendulum",
    "sourcePdfPath": "public/Level 5/Learning/Mechanisms & Simulators/Big Pendulum/26. The Big Pendulum-Teaching Slides.pdf",
    "sourcePageCount": 20,
    "questions": [
      {
        "id": "level-5-big-pendulum-01",
        "topic": "pendulum-motion",
        "learningSlide": 7,
        "prompt": "Which movement of the boom makes the big pendulum ride swing?",
        "choices": [
          "The boom swings back and forth like a pendulum",
          "The boom stays fixed while the base moves",
          "The boom moves only vertically",
          "The boom travels in a straight horizontal path"
        ],
        "correctIndex": 0,
        "hint": "Think about the long arm of the ride.",
        "explanation": "Slide 7 identifies the boom's swinging pendulum motion as the source of the ride's movement."
      },
      {
        "id": "level-5-big-pendulum-02",
        "topic": "pendulum-motion",
        "learningSlide": 7,
        "prompt": "In the lesson's simple pendulum model, which two main elements are described?",
        "choices": [
          "Two conveyor belts",
          "A pendulum ball and a suspending line",
          "A wheel and a steering rack",
          "Two electric motors"
        ],
        "correctIndex": 1,
        "hint": "Look for what hangs and what holds it.",
        "explanation": "Slide 7 describes the idealized simple pendulum with a ball and suspending line (called a cycloid in the slides)."
      },
      {
        "id": "level-5-big-pendulum-03",
        "topic": "ride-safety",
        "learningSlide": 5,
        "prompt": "A big-pendulum seat belt is damaged. What does the lesson say to do?",
        "choices": [
          "Ride carefully without fastening it",
          "Try to repair it during the ride",
          "Tell the staff and refuse to ride",
          "Ask another rider to hold the belt"
        ],
        "correctIndex": 2,
        "hint": "Which action prevents a dangerous ride?",
        "explanation": "Slide 5 instructs riders to inform staff and refuse the ride if the belt is damaged or the seat cannot be secured."
      },
      {
        "id": "level-5-big-pendulum-04",
        "topic": "ride-safety",
        "learningSlide": 19,
        "prompt": "According to the lesson, what serves as the usual main restraint on a big-pendulum ride?",
        "choices": [
          "The rider's hands",
          "The footrest alone",
          "The seat belt alone",
          "A shoulder restraint, with a seat belt as secondary protection"
        ],
        "correctIndex": 3,
        "hint": "The slide distinguishes the main restraint from secondary protection.",
        "explanation": "Slide 19 says the shoulder restraint is usually primary, with the seat belt as secondary protection."
      },
      {
        "id": "level-5-big-pendulum-05",
        "topic": "model-mechanism",
        "learningSlide": 10,
        "prompt": "Which two motions does the classroom big-pendulum model demonstrate?",
        "choices": [
          "A swinging boom and a rotating seat cabin",
          "A rising platform and a rolling wheel",
          "A stationary seat and a moving floor",
          "A fixed boom and a sliding base"
        ],
        "correctIndex": 0,
        "hint": "Find the two parts that move.",
        "explanation": "Slide 10 instructs students to build a model whose boom swings and whose seat cabin rotates."
      },
      {
        "id": "level-5-big-pendulum-06",
        "topic": "model-mechanism",
        "learningSlide": 10,
        "prompt": "Why does the model use 2-by-4 building blocks connected to the large motor?",
        "choices": [
          "To make the cockpit lights blink",
          "To move the boom to its lowest starting position",
          "To count passengers",
          "To measure atmospheric pressure"
        ],
        "correctIndex": 1,
        "hint": "Think about what must happen before the swing starts.",
        "explanation": "Slide 10 describes these blocks as an initialization handle to lower and initialize the boom position."
      },
      {
        "id": "level-5-big-pendulum-07",
        "topic": "initialization",
        "learningSlide": 11,
        "prompt": "Which part of the boom's planned swing does the flowchart discussion treat as initialization?",
        "choices": [
          "From one highest side to the other highest side repeatedly",
          "Only rotating the seat cabin",
          "From the lowest point toward the highest point",
          "A complete stop after every swing"
        ],
        "correctIndex": 2,
        "hint": "The lesson separates the first movement from the repeating loop.",
        "explanation": "Slide 11 treats the movement from the lowest to the highest position as initialization before the repeated side-to-side swing."
      },
      {
        "id": "level-5-big-pendulum-08",
        "topic": "initialization",
        "learningSlide": 12,
        "prompt": "Which motor direction values are used in the initialization instructions?",
        "choices": [
          "100 for clockwise and 80 for counterclockwise",
          "10 for clockwise and 20 for counterclockwise",
          "0 for clockwise and 2 for counterclockwise",
          "1 for clockwise and -1 for counterclockwise"
        ],
        "correctIndex": 3,
        "hint": "The two direction values have opposite signs.",
        "explanation": "Slide 12 assigns 1 to clockwise steering and -1 to counterclockwise steering."
      },
      {
        "id": "level-5-big-pendulum-09",
        "topic": "speed-control",
        "learningSlide": 14,
        "prompt": "The program decreases a speed value by 2 every 0.02 seconds. Starting at 100, what is the value after three decreases?",
        "choices": [
          "94",
          "90",
          "98",
          "96"
        ],
        "correctIndex": 0,
        "hint": "Subtract two three times.",
        "explanation": "Slide 14 specifies a decrease of 2 every 0.02 seconds: 100 - 2 - 2 - 2 = 94."
      },
      {
        "id": "level-5-big-pendulum-10",
        "topic": "speed-control",
        "learningSlide": 18,
        "prompt": "Which idea does the lesson suggest for improving how the boom returns to its starting position?",
        "choices": [
          "Keep motor power at its maximum continuously",
          "Use motor position information or a sensor to find the lowest point",
          "Remove the boom from the model",
          "Ignore the starting position"
        ],
        "correctIndex": 1,
        "hint": "How could the robot recognize where its boom is?",
        "explanation": "Slide 18 suggests recording motor position or using a sensor to detect the lowest boom position during initialization."
      }
    ]
  },
  "level-6-vending-machine": {
    "projectId": "level-6-vending-machine",
    "title": "Vending Machine",
    "sourcePdfPath": "public/Level 6/Learning/Mechanisms & Simulators/Vending Machine/27.Vending Machine-Slides.pdf",
    "sourcePageCount": 24,
    "questions": [
      {
        "id": "ven-01",
        "topic": "vending-operation",
        "learningSlide": 7,
        "prompt": "What makes a traditional vending machine dispense a selected item?",
        "choices": [
          "Payment followed by choosing an item",
          "Measuring nearby wind speed",
          "Detecting a human face alone",
          "Pressing a motor shaft directly"
        ],
        "correctIndex": 0,
        "hint": "The machine needs purchase input.",
        "explanation": "Slide 7 describes coin insertion and item-button selection."
      },
      {
        "id": "ven-02",
        "topic": "vending-operation",
        "learningSlide": 9,
        "prompt": "What feature can smart vending machines provide to operators?",
        "choices": [
          "Only accept loose coins forever",
          "Monitor stock and alert staff when items run low",
          "Disable inventory checks",
          "Replace every item with a barcode"
        ],
        "correctIndex": 1,
        "hint": "Inventory monitoring supports restocking.",
        "explanation": "Slide 9 describes automatic low-stock notifications."
      },
      {
        "id": "ven-03",
        "topic": "tag-code-hardware",
        "learningSlide": 12,
        "prompt": "Which port connects the AI vision module?",
        "choices": [
          "M1",
          "M4",
          "P8",
          "An audio-only output"
        ],
        "correctIndex": 2,
        "hint": "Tag scanning requires a sensor connection.",
        "explanation": "Slide 12 assigns AI vision to P8."
      },
      {
        "id": "ven-04",
        "topic": "tag-code-hardware",
        "learningSlide": 14,
        "prompt": "Which vision mode reads the vending-machine payment tags?",
        "choices": [
          "Road recognition",
          "Ball tracking",
          "Rainfall sensing",
          "Tag-code recognition"
        ],
        "correctIndex": 3,
        "hint": "The program identifies tags as prices.",
        "explanation": "Slide 14 sets tag-code recognition mode."
      },
      {
        "id": "ven-05",
        "topic": "price-total",
        "learningSlide": 14,
        "prompt": "What is the initial value of Total Price?",
        "choices": [
          "0",
          "5",
          "100",
          "999"
        ],
        "correctIndex": 0,
        "hint": "The total starts empty before adding recognised prices.",
        "explanation": "Slide 14 initializes Total Price to zero."
      },
      {
        "id": "ven-06",
        "topic": "price-total",
        "learningSlide": 16,
        "prompt": "When should Product Price be added to Total Price?",
        "choices": [
          "When Product Price is less than zero",
          "When Product Price is greater than zero",
          "Whenever the camera is disconnected",
          "Only after clearing all prices"
        ],
        "correctIndex": 1,
        "hint": "Only valid positive price codes should contribute.",
        "explanation": "Slide 16 adds a positive Product Price to the total."
      },
      {
        "id": "ven-07",
        "topic": "hatch-release",
        "learningSlide": 17,
        "prompt": "What condition unlocks the left container hatch in the basic lesson?",
        "choices": [
          "Total Price less than 0",
          "Any unrecognized tag",
          "Total Price greater than 5",
          "The camera cannot detect a price"
        ],
        "correctIndex": 2,
        "hint": "A sufficient total triggers left-hatch delivery.",
        "explanation": "Slide 17 checks Total Price > 5 for the left hatch."
      },
      {
        "id": "ven-08",
        "topic": "hatch-release",
        "learningSlide": 19,
        "prompt": "What happens to Total Price after an item is dispensed?",
        "choices": [
          "It is doubled",
          "It becomes a permanent password",
          "It changes into the motor speed",
          "It is reset to zero"
        ],
        "correctIndex": 3,
        "hint": "The next transaction needs a fresh total.",
        "explanation": "Slide 19 clears Total Price after delivery."
      },
      {
        "id": "ven-09",
        "topic": "extension",
        "learningSlide": 22,
        "prompt": "What new pricing rule is required in the vending-machine expansion?",
        "choices": [
          "Set different fixed prices for left and right containers",
          "Make both containers permanently free",
          "Remove all price comparisons",
          "Stop recognizing product tags"
        ],
        "correctIndex": 0,
        "hint": "Each container should have its own cost.",
        "explanation": "Slide 22 calls for fixed prices per container."
      },
      {
        "id": "ven-10",
        "topic": "extension",
        "learningSlide": 22,
        "prompt": "What extra calculation should the expanded vending machine perform?",
        "choices": [
          "Calculate only the screen brightness",
          "Calculate the remaining balance",
          "Count the wings on a robot",
          "Measure the room pressure"
        ],
        "correctIndex": 1,
        "hint": "The customer may pay more than the item's fixed price.",
        "explanation": "Slide 22 asks to calculate balance after selling."
      }
    ]
  }
};
export function getQuizBank(projectId) {
  return Object.prototype.hasOwnProperty.call(BANKS, projectId) ? BANKS[projectId] : null;
}
