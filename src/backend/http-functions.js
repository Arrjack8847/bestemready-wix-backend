import { response } from 'wix-http-functions';
import { members } from 'wix-members.v2';
import wixData from 'wix-data';

const READ = { suppressAuth: true, consistentRead: true };
const WRITE = { suppressAuth: true };
const VERSION = 'v1';

function json(status, body) {
  return response({
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store'
    },
    body: JSON.stringify(body)
  });
}

// Authentication always comes from Wix, never request headers parsed by us,
// request body, query string, or a caller-supplied member ID.
async function identity() {
  let member;
  try { member = await members.getCurrentMember(); }
  catch { return { error: json(401, { error: 'MEMBER_AUTH_REQUIRED' }) }; }
  if (!member || typeof member._id !== 'string' || !member._id) {
    return { error: json(401, { error: 'MEMBER_AUTH_REQUIRED' }) };
  }
  if (member.status !== 'APPROVED') {
    return { error: json(403, { error: 'MEMBER_NOT_APPROVED' }) };
  }
  return { member };
}

async function findProfile(memberId) {
  const result = await wixData.query('StudentProfiles')
    .eq('_id', memberId).eq('memberId', memberId).limit(1).find(READ);
  return result.items[0] || null;
}

// The member ID is the unique item ID. A concurrent or repeated initialization
// cannot overwrite an existing record, reset progress, or create duplicates.
async function ensureProfile(member) {
  const existing = await findProfile(member._id);
  if (existing) return existing;
  const now = new Date();
  const item = {
    _id: member._id,
    memberId: member._id,
    studentCode: 'STEM-' + member._id,
    displayName: String(member.profile?.nickname || 'Student').slice(0, 100),
    accountStatus: 'Active',
    enrolledAt: now,
    lastActiveAt: now,
    progressVersion: 1
  };
  try {
    return await wixData.insert('StudentProfiles', item, WRITE);
  } catch (error) {
    const concurrent = await findProfile(member._id);
    if (concurrent) return concurrent;
    throw error;
  }
}

function active(profile) {
  return profile.accountStatus === 'Active';
}

function publicProfile(profile) {
  return {
    studentCode: profile.studentCode,
    displayName: profile.displayName,
    accountStatus: profile.accountStatus,
    enrolledAt: profile.enrolledAt,
    progressVersion: profile.progressVersion
  };
}

// Only known, fixed collections and authenticated member IDs are used.
async function dashboard(profile) {
  const id = profile.memberId;
  const scoped = collection => wixData.query(collection)
    .eq('memberId', id).eq('curriculumVersion', VERSION);
  const [levels, learning, building, quizzes, challenges, awards] = await Promise.all([
    scoped('LevelProgress').limit(50).find(READ),
    scoped('LearningProgress').eq('status', 'Completed').limit(1).find(READ),
    scoped('BuildingProgress').eq('status', 'Completed').limit(1).find(READ),
    scoped('QuizAttempts').limit(1).find(READ),
    scoped('BuildChallenges').limit(1).find(READ),
    scoped('Achievements').limit(50).find(READ)
  ]);
  // Missing levels are virtual defaults; no unnecessary empty rows.
  const levelProgress = Array.from({length: 6}, (_, i) => {
    const level = i + 1;
    const matches = levels.items.filter(row => row.level === level);
    if (matches.length > 1) throw new Error('DUPLICATE_LEVEL');
    const row = matches[0];
    return {
      level,
      status: row ? row.status : level === 1 ? 'Unlocked' : 'Locked',
      learningCompleted: row?.learningCompleted ?? 0,
      buildingCompleted: row?.buildingCompleted ?? 0,
      quizPassed: row?.quizPassed === true,
      challengePassed: row?.challengePassed === true
    };
  });
  if (levels.hasNext()) throw new Error('INVALID_LEVEL_RECORDS');
  return {
    profile: publicProfile(profile),
    curriculumVersion: VERSION,
    levels: levelProgress,
    totals: {
      learningCompleted: learning.totalCount,
      buildingCompleted: building.totalCount,
      quizAttempts: quizzes.totalCount,
      buildChallenges: challenges.totalCount,
      achievements: awards.totalCount
    },
    achievements: awards.items.map(a => ({
      achievementId: a.achievementId, level: a.level, awardedAt: a.awardedAt
    })),
    hasMoreAchievements: awards.hasNext()
  };
}

function failure() {
  // Do not disclose database details, student IDs, or tokens in errors.
  return json(500, { error: 'LMS_REQUEST_FAILED' });
}

export function get_lmsHealth() {
  return json(200, { service: 'bestemready-lms', version: 1 });
}

export async function get_lmsIdentity() {
  const auth = await identity();
  if (auth.error) return auth.error;
  return json(200, { memberId: auth.member._id });
}

// POST only; ignores all caller-provided data.
export async function post_lmsInitialize() {
  const auth = await identity();
  if (auth.error) return auth.error;
  try {
    const profile = await ensureProfile(auth.member);
    if (!active(profile)) return json(403, { error: 'STUDENT_NOT_ACTIVE' });
    return json(200, { profile: publicProfile(profile) });
  } catch { return failure(); }
}

// GET only; does not create rows or reset progress.
export async function get_lmsDashboard() {
  const auth = await identity();
  if (auth.error) return auth.error;
  try {
    const profile = await findProfile(auth.member._id);
    if (!profile) return json(404, { error: 'STUDENT_NOT_INITIALIZED' });
    if (!active(profile)) return json(403, { error: 'STUDENT_NOT_ACTIVE' });
    return json(200, await dashboard(profile));
  } catch { return failure(); }
}
