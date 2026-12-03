import {catalog} from "./student-progress-catalog.js";
const learning=new Set(catalog.learning),building=new Set([...catalog.building,...catalog.reference]);
export function readResumeActivity(row){
 const v=row.resumeActivity;
 if(v==null)return null;
 if(typeof v!=="object"||Array.isArray(v)||Object.keys(v).length!==3||v.projectId!==row.currentLessonId||!["visit","finish"].includes(v.kind)||!(v.mode==="learning"?learning.has(v.projectId):v.mode==="building"?building.has(v.projectId):false)||row.course!=="robot")throw Error("INVALID_RESUME_ACTIVITY");
 return {projectId:v.projectId,mode:v.mode,kind:v.kind};
}
