// Private server-only quiz registry. Pinned to cb28edbc5949bfe88f1e221fa1925885c1c45b80
import l1 from "./quiz-banks/level-1.js";
import l2 from "./quiz-banks/level-2.js";
import l3 from "./quiz-banks/level-3.js";
import l4 from "./quiz-banks/level-4.js";
import l5 from "./quiz-banks/level-5.js";
import l6 from "./quiz-banks/level-6.js";
export const bankRevision="cb28edbc5949bfe88f1e221fa1925885c1c45b80";
const banks={...l1,...l2,...l3,...l4,...l5,...l6};
export const bankCount=Object.keys(banks).length;
export const getQuizBank=id=>Object.hasOwn(banks,id)?banks[id]:null;
