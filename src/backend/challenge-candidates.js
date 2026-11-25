// Conservative Level 2 pilot: original independently approved evidence only.
// Source: Arrjack8847/learn-build-robot@444ef548d5372ed2baf9de4aa48d02b331869cd3; full frontend registry evaluation still pending.
const candidates = [
  {
    "projectId": "level-2-axe-robot",
    "variantId": "level-2-axe-robot",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_9f9583daaf254686980490a8cde41384.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_29fc0c0478c14c759833718a9da5180b~mv2.webp",
    "questions": [
      "Does your completed model have the tall perforated upright on the rectangular base?",
      "Can you identify the red-and-white axe head across the upper frame on your model?",
      "Have you fitted the round joint directly below the axe head in the same position as the manual?",
      "Does the finished assembly include the gray control block inside the lower frame?",
      "Does your model match the manual's arrangement of the red pin connections aligning the upper mechanism?"
    ]
  },
  {
    "projectId": "level-2-batting-robot",
    "variantId": "level-2-batting-robot",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_ba70dd634abd49cf95a1a0ad467911d2.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_38b159aa9b9f4e2abdf14ce5710475e1~mv2.webp",
    "questions": [
      "Does your completed model have two parallel upright white support beams?",
      "Can you identify the top white crosspiece joining the uprights on your model?",
      "Have you fitted the red cylindrical joint at the lower front in the same position as the manual?",
      "Does the finished assembly include the rectangular control brick behind the frame?",
      "Does your model match the manual's arrangement of the bracing between the lower support beams?"
    ]
  },
  {
    "projectId": "level-2-fan-robot",
    "variantId": "level-2-fan-robot",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_0b1c8872fa7b4920a91101276c3da729.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_2c635b0e7a204791be6d60ffd02d90f4~mv2.webp",
    "questions": [
      "Does your completed model have white rotor arms extending around the center hub?",
      "Can you identify the red circular rotor hub at the front on your model?",
      "Have you fitted the gray motor housing behind the rotor in the same position as the manual?",
      "Does the finished assembly include the rectangular controller beside the base?",
      "Does your model match the manual's arrangement of clearance around the long fan rotor blades?"
    ]
  },
  {
    "projectId": "level-2-pirate-ship",
    "variantId": "level-2-pirate-ship",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_00644c98f0204033a9713840dfc58dbc.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_553eef5874984e7ea920fa778fc95795~mv2.webp",
    "questions": [
      "Does your completed model have two triangular white side support frames?",
      "Can you identify the suspended ship-shaped assembly between the supports on your model?",
      "Have you fitted the high crosswise axle connecting the supports in the same position as the manual?",
      "Does the finished assembly include the wide horizontal feet along the bottom?",
      "Does your model match the manual's arrangement of an open swinging space around the hanging body?"
    ]
  },
  {
    "projectId": "level-2-push-ups",
    "variantId": "level-2-push-ups",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_af76a0de49e04957b283cc49438c5989.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_8f677f3bb6bb4345be37169b16135243~mv2.webp",
    "questions": [
      "Does your completed model have two elongated gray legs under the body?",
      "Can you identify flat foot beams fitted at the ends of both legs on your model?",
      "Have you fitted the central gray motor and control housing in the same position as the manual?",
      "Does the finished assembly include the red and blue joints near the upper body?",
      "Does your model match the manual's arrangement of the aligned stance of the two lower legs?"
    ]
  },
  {
    "projectId": "level-2-rotating-flying-chair",
    "variantId": "level-2-rotating-flying-chair",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_c3b083b9ebae4025b7d68017b64dd1aa.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_844498aaff374318abbc0c46e366a010~mv2.webp",
    "questions": [
      "Does your completed model have a long horizontal white upper beam?",
      "Can you identify two red upright pieces along the upper beam on your model?",
      "Have you fitted two spaced vertical supports below the beam in the same position as the manual?",
      "Does the finished assembly include the dark end-mounted rotating component?",
      "Does your model match the manual's arrangement of the aligned upper beam and lower frame?"
    ]
  },
  {
    "projectId": "level-2-throwing-robot",
    "variantId": "level-2-throwing-robot",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_969f1f7595fa447c9e81598fd5d5a5dd.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_7ac82d175d824ad7b715a1b0c31aa18c~mv2.webp",
    "questions": [
      "Does your completed model have two inclined white support rails?",
      "Can you identify the long throwing lever between the frame rails on your model?",
      "Have you fitted the gray controller attached at one base end in the same position as the manual?",
      "Does the finished assembly include blue connector pins along the sloping beams?",
      "Does your model match the manual's arrangement of open clearance above the long throwing arm?"
    ]
  },
  {
    "projectId": "level-2-mechanical-dog",
    "variantId": "level-2-mechanical-dog",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_07f47f0b3c5c4a32b68f1152a8c02093.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_c1c8e028f5ff4928864d1bbce2c4972b~mv2.webp",
    "questions": [
      "Does your completed model have four downward legs beneath the rectangular body?",
      "Can you identify dark feet attached to all four legs on your model?",
      "Have you fitted two white rails joining the upper body in the same position as the manual?",
      "Does the finished assembly include the front and rear upright leg joints?",
      "Does your model match the manual's arrangement of a level four-legged standing position?"
    ]
  },
  {
    "projectId": "level-2-scaling-ladder",
    "variantId": "level-2-scaling-ladder",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_39cdb93334904fa18a188f9d5a2a7c96.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_84d9be02b89048f4a2ce20f925dce5bc~mv2.webp",
    "questions": [
      "Does your completed model have the long pair of parallel ladder rails?",
      "Can you identify four wheels attached to the lower chassis on your model?",
      "Have you fitted red connections near the front of the ladder in the same position as the manual?",
      "Does the finished assembly include cross-braces between the two ladder rails?",
      "Does your model match the manual's arrangement of the ladder positioned above the wheeled base?"
    ]
  },
  {
    "projectId": "level-2-tower-crane",
    "variantId": "level-2-tower-crane",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_df23e113a7f7491a8a40730a0a1e5da9.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_51a593831da44907916d756c178b296c~mv2.webp",
    "questions": [
      "Does your completed model have a tall vertical perforated mast?",
      "Can you identify the long horizontal boom above the mast on your model?",
      "Have you fitted the triangular brace below the long boom in the same position as the manual?",
      "Does the finished assembly include the dark end fitting at the crane boom tip?",
      "Does your model match the manual's arrangement of the stable lower base carrying the upright mast?"
    ]
  },
  {
    "projectId": "level-2-manual-flashlight",
    "variantId": "level-2-manual-flashlight",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_0e2b16ec833946eaa67305b1b38fc319.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_502826d2a60c4a2d8763b1d9e1bc90c2~mv2.webp",
    "questions": [
      "Does your completed model have the long white beam-constructed flashlight body?",
      "Can you identify a dark head fitting at the raised end on your model?",
      "Have you fitted blue connector pins near the light-head joint in the same position as the manual?",
      "Does the finished assembly include the matching rectangular gray controller?",
      "Does your model match the manual's arrangement of the completed flashlight and its matching controller unit?"
    ]
  },
  {
    "projectId": "level-2-jumping-machine",
    "variantId": "level-2-jumping-machine",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_0d9f6f2dec834ead9e33b7c90d06e15f.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_bb88beeb0e014c59b7ac87f6a560f133~mv2.webp",
    "questions": [
      "Does your completed model have the tall mast attached to a rectangular base?",
      "Can you identify the round dark top wheel attached to the mast on your model?",
      "Have you fitted the red drive joint near the foot of the mast in the same position as the manual?",
      "Does the finished assembly include horizontal support rails on both sides of the upright?",
      "Does your model match the manual's arrangement of the top wheel secured rather than left loose?"
    ]
  },
  {
    "projectId": "level-2-see-saw-v1",
    "variantId": "level-2-see-saw-v1",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_b23c014f2a3446359a14032430ea48b8.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_10a3de65c5424b52b9687ffc8f7be07e~mv2.webp",
    "questions": [
      "Does your completed model have the long balancing beam seated on its central pivot?",
      "Can you identify dark end pieces at both beam tips on your model?",
      "Have you fitted the lower white supporting frame beneath the pivot in the same position as the manual?",
      "Does the finished assembly include red connectors beneath the central structure?",
      "Does your model match the manual's arrangement of the balanced left-and-right beam layout shown in Version 1?"
    ]
  },
  {
    "projectId": "level-2-see-saw-v1",
    "variantId": "level-2-see-saw-v2",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_e349f1cbc2934e179872a23a815df844.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_3f258acdb43a43a9b4f3dcb49e4ac259~mv2.webp",
    "questions": [
      "Does your completed model have the long white beam placed on its central support?",
      "Can you identify dark end fittings at both ends of the beam on your model?",
      "Have you fitted the short triangular lower support in the same position as the manual?",
      "Does the finished assembly include red fittings around the lower central frame?",
      "Does your model match the manual's arrangement of the exact Version 2 pivot-and-beam arrangement?"
    ]
  },
  {
    "projectId": "level-2-tongs",
    "variantId": "level-2-tongs",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_2865bdb79f2c48f88386b685adc5bb8f.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_3b85a261f55c4b0a921f5d7f436ae085~mv2.webp",
    "questions": [
      "Does your completed model have the red curved gripping head at the front?",
      "Can you identify the long gray handle behind the gripping head on your model?",
      "Have you fitted the downward arm joined at the central pivot in the same position as the manual?",
      "Does the finished assembly include blue and dark connection pins on the moving arms?",
      "Does your model match the manual's arrangement of the aligned gripping head and extended handle?"
    ]
  },
  {
    "projectId": "level-2-bridge",
    "variantId": "level-2-bridge",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_65862b24eee445128168f5de4ee80ee1.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_954725a597f3416a80ad9f932b12edcc~mv2.webp",
    "questions": [
      "Does your completed model have two matching triangular bridge trusses?",
      "Can you identify diagonal white braces within both trusses on your model?",
      "Have you fitted red pins along the lower bridge rails in the same position as the manual?",
      "Does the finished assembly include crosspieces holding the two trusses together?",
      "Does your model match the manual's arrangement of a level span across the bridge ends?"
    ]
  },
  {
    "projectId": "level-2-mechanisms-simulators-crane",
    "variantId": "level-2-mechanisms-simulators-crane",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_e899154e23df4b3ca5f313347744217c.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_490b8ebc5f754c78ad065145b08a0c6c~mv2.webp",
    "questions": [
      "Does your completed model have four wheels beneath the rolling chassis?",
      "Can you identify the long inclined boom above the base on your model?",
      "Have you fitted red axle connectors near the lower boom pivot in the same position as the manual?",
      "Does the finished assembly include two parallel perforated rails making the extended boom?",
      "Does your model match the manual's arrangement of the boom raised above the wheeled base?"
    ]
  },
  {
    "projectId": "level-2-door",
    "variantId": "level-2-door",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_9f73091b93e9459fac2603819689b4ba.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_1d6ebe7c2fe1451eb7752b8f91b44432~mv2.webp",
    "questions": [
      "Does your completed model have a rectangular white outer door frame?",
      "Can you identify the red gear on the right side of the door on your model?",
      "Have you fitted the blue motor or axle beside the gear in the same position as the manual?",
      "Does the finished assembly include two vertical supports attached to the base?",
      "Does your model match the manual's arrangement of a clear center opening inside the door frame?"
    ]
  },
  {
    "projectId": "level-2-double-beam-crane",
    "variantId": "level-2-double-beam-crane",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_cf9221967f804769ad6e7d3d50c47eab.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_ec5799a3178d4523aa9c45ba1a43e21d~mv2.webp",
    "questions": [
      "Does your completed model have two vertical crane supports at opposite ends?",
      "Can you identify the long top horizontal beam connecting both ends on your model?",
      "Have you fitted red feet under each upright support in the same position as the manual?",
      "Does the finished assembly include the dark-and-red drive assembly on the upper beam?",
      "Does your model match the manual's arrangement of an unobstructed span below the top beam?"
    ]
  },
  {
    "projectId": "level-2-gearbox",
    "variantId": "level-2-gearbox",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_47fcd935e8894045b7b4017ab210183e.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_24f9543cee5647f8bd3f8e2ce975dd3e~mv2.webp",
    "questions": [
      "Does your completed model have the large exposed gray gears along the shaft?",
      "Can you identify the smaller black gears by the motor block on your model?",
      "Have you fitted the gray drive housing between the beams in the same position as the manual?",
      "Does the finished assembly include the long horizontal lower support rails?",
      "Does your model match the manual's arrangement of the connected and aligned gear axle assembly?"
    ]
  },
  {
    "projectId": "level-2-hand-crank",
    "variantId": "level-2-hand-crank",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_088e2b77a9a746fd9508de9054bf429d.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_afba7e2f372c45ff867182f08697aa0b~mv2.webp",
    "questions": [
      "Does your completed model have a tall white perforated mast on the gray base?",
      "Can you identify the large circular gear at the mast top on your model?",
      "Have you fitted the dark hand crank attached at the gear center in the same position as the manual?",
      "Does the finished assembly include flat horizontal base beams supporting the mast?",
      "Does your model match the manual's arrangement of the crank and upper gear joined into one mechanism?"
    ]
  },
  {
    "projectId": "level-2-spinning-bike",
    "variantId": "level-2-spinning-bike",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_545ec9836f684200a380780cf94b3f6b.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_6ea585deb5d647e48be5724f466a66f2~mv2.webp",
    "questions": [
      "Does your completed model have the curved upright white frame?",
      "Can you identify the red drive assembly beside the lower frame on your model?",
      "Have you fitted yellow connector pieces along the upper structure in the same position as the manual?",
      "Does the finished assembly include the dark rotating wheel on the upright mechanism?",
      "Does your model match the manual's arrangement of the completed curved frame attached to its base?"
    ]
  },
  {
    "projectId": "level-2-swing",
    "variantId": "level-2-swing",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_79f268a64faf430cb97a7685c2a36780.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_8e24155631c947399043eb197eba1237~mv2.webp",
    "questions": [
      "Does your completed model have two inclined beam supports around the swing?",
      "Can you identify the hanging dark swing assembly under the top beam on your model?",
      "Have you fitted the gray control brick next to the base in the same position as the manual?",
      "Does the finished assembly include yellow joints at the raised support connections?",
      "Does your model match the manual's arrangement of the central open space for the suspended assembly?"
    ]
  },
  {
    "projectId": "level-2-treadmill",
    "variantId": "level-2-treadmill",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_7224ffa602fa4c4fbc370822909a57e0.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_f11ee9d4ae3b42fabfc581edd63ed9e6~mv2.webp",
    "questions": [
      "Does your completed model have two long white sloping support rails?",
      "Can you identify red connectors at the lower front corners on your model?",
      "Have you fitted small yellow fittings near the upper ends in the same position as the manual?",
      "Does the finished assembly include the broad gray platform between the rails?",
      "Does your model match the manual's arrangement of matching alignment of the left and right incline beams?"
    ]
  },
  {
    "projectId": "level-2-battery-robot",
    "variantId": "level-2-battery-robot",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_707b4397bb0f43bcb07fc2c83735393a.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_985e0a04acd54bae9b3b4cebdab69e83~mv2.webp",
    "questions": [
      "Does your completed model have two large wheels on opposite sides of the chassis?",
      "Can you identify the gray rectangular controller above the base on your model?",
      "Have you fitted red axle joints near both wheels in the same position as the manual?",
      "Does the finished assembly include white frame beams supporting the drive parts?",
      "Does your model match the manual's arrangement of the completed two-wheeled body standing evenly?"
    ]
  },
  {
    "projectId": "level-2-walking-robot",
    "variantId": "level-2-walking-robot",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_b9e03b9e4fe64cf18c49fd214b63ef62.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_55c75bc666d94f22bdd189a43a2bfc66~mv2.webp",
    "questions": [
      "Does your completed model have two long legs beneath the upright torso?",
      "Can you identify broad dark feet attached to both legs on your model?",
      "Have you fitted red pivot connections along the leg assemblies in the same position as the manual?",
      "Does the finished assembly include the pair of dark round upper components?",
      "Does your model match the manual's arrangement of the balanced two-legged walking-robot stance?"
    ]
  },
  {
    "projectId": "level-2-harp",
    "variantId": "level-2-harp",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_127112d924ea469091806c1c47dce36b.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_3af8bd31a4214328b902503ac0416e9a~mv2.webp",
    "questions": [
      "Does your completed model have the tall white vertical harp frame?",
      "Can you identify the red top connector on the raised support on your model?",
      "Have you fitted blue and gray pins along the vertical frame in the same position as the manual?",
      "Does the finished assembly include the gray controller assembled beside the harp?",
      "Does your model match the manual's arrangement of the extended harp upright secured on its lower foot?"
    ]
  },
  {
    "projectId": "level-2-helicopter",
    "variantId": "level-2-helicopter",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/7fc4ca_84b18e894b42437bbed9e9a1aba5a761.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_0f184ae4bd96401e92dd6491b4c85c6a~mv2.webp",
    "questions": [
      "Does your completed model have the long rotor mounted above the body?",
      "Can you identify the red-and-gray central fuselage frame on your model?",
      "Have you fitted white landing skids below the body in the same position as the manual?",
      "Does the finished assembly include the narrow tail reaching behind the fuselage?",
      "Does your model match the manual's arrangement of the red-and-blue rotor hub above the main body?"
    ]
  },
  {
    "projectId": "level-2-lifting-door",
    "variantId": "level-2-lifting-door",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_cec9616801f946c2ae0043bc95f8a536.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_9793319dead0497ab32fa732964a4920~mv2.webp",
    "questions": [
      "Does your completed model have two parallel vertical guide rails?",
      "Can you identify the red motor or gear unit across the upper frame on your model?",
      "Have you fitted the central lifting carriage between the uprights in the same position as the manual?",
      "Does the finished assembly include lower gray support pieces on both sides?",
      "Does your model match the manual's arrangement of the straight door mechanism held inside its guide rails?"
    ]
  },
  {
    "projectId": "level-2-teeterboard",
    "variantId": "level-2-teeterboard",
    "sourceUrl": "https://fe3fa828-9f74-45e8-97f7-8d00cbb7fba0.usrfiles.com/ugd/78042f_2178e928238b40e8afd79d03ec978435.pdf",
    "imageUrl": "https://static.wixstatic.com/media/78042f_24d82e357e43471f96a8219f3444ebdb~mv2.webp",
    "questions": [
      "Does your completed model have a long white balancing beam on a middle pivot?",
      "Can you identify dark fittings at both ends of the beam on your model?",
      "Have you fitted the short lower supporting frame in the same position as the manual?",
      "Does the finished assembly include red pins near the middle base joints?",
      "Does your model match the manual's arrangement of the aligned Teeterboard beam extending evenly to both sides?"
    ]
  }
];
export function getChallengeCandidates(level) {
  return level === 2 ? candidates : [];
}
