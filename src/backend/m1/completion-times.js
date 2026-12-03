// Existing records may predate per-activity timestamps; never invent their dates.
export function completionTimes(row){
 const value=row.completionTimes??{};
 if(typeof value!=="object"||Array.isArray(value)||value===null)throw Error("INVALID_COMPLETION_TIMES");
 const allowed=new Set([...row.completedLessonIds.map(id=>"learning:"+id),...row.completedProjectIds.map(id=>"building:"+id)]);
 if(Object.entries(value).some(([k,v])=>!allowed.has(k)||!Number.isSafeInteger(v)||v<=0))throw Error("INVALID_COMPLETION_TIMES");
 return {...value};
}
