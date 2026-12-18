const VIRTUAL_CAM_PATTERNS = [
  'obs virtual',
  'obs-camera',
  'manycam',
  'snap camera',
  'youcam',
  'splitcam',
  'xsplit',
  'camtwist',
  'virtualcam',
  'e2esoft',
  'streamlabs',
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Verify the active webcam track is not a virtual software video injector.
 */
export function checkCameraStreamIntegrity(stream) {
  if (!stream || typeof stream.getVideoTracks !== 'function') {
    return { ok: true };
  }
  const track = stream.getVideoTracks()[0];
  if (!track) {
    return { ok: false, reason: 'No active camera video track detected.' };
  }
  if (track.readyState === 'ended') {
    return { ok: false, reason: 'Camera stream ended. Please re-enable your camera.' };
  }
  const label = String(track.label || '').trim().toLowerCase();
  const matched = VIRTUAL_CAM_PATTERNS.find((pat) => label.includes(pat));
  if (matched) {
    return {
      ok: false,
      reason: `Virtual camera blocked ("${track.label}"). Please switch to a real physical webcam or phone camera.`,
    };
  }
  return { ok: true };
}

/**
 * Draw current video frame scaled cleanly to <= maxWidth for fast upload & inference.
 */
export function snapshotVideoFrame(videoEl, canvasEl, quality = 0.84, maxWidth = 640) {
  const vw = videoEl.videoWidth || 640;
  const vh = videoEl.videoHeight || 480;
  const scale = vw > maxWidth ? maxWidth / vw : 1;
  const w = Math.max(160, Math.round(vw * scale));
  const h = Math.max(120, Math.round(vh * scale));
  canvasEl.width = w;
  canvasEl.height = h;
  const ctx = canvasEl.getContext('2d');
  ctx.drawImage(videoEl, 0, 0, w, h);
  return canvasEl.toDataURL('image/jpeg', quality);
}

/**
 * Capture a compact ~270ms micro-burst (clean 640px baseline + 210ms glow + 60ms settle)
 * while omitting duplicate frame0 upload (backend prepends `image` automatically).
 */
export async function captureLivenessBurst({
  videoEl,
  canvasEl,
  challenge = null,
  onGlowChange = null,
}) {
  if (!videoEl || !canvasEl) {
    throw new Error('Camera is not ready.');
  }
  const camCheck = checkCameraStreamIntegrity(videoEl.srcObject);
  if (!camCheck.ok) {
    throw new Error(camCheck.reason);
  }

  // Frame 0: full 640px clean baseline (identical quality for SFace & audit proof)
  const frame0 = snapshotVideoFrame(videoEl, canvasEl, 0.86, 640);

  // Brief 210ms screen-tint illumination for real-vs-replay skin reflection check
  const glowCss = challenge?.glow_css || 'rgba(0, 225, 255, 0.34)';
  if (typeof onGlowChange === 'function') {
    onGlowChange(glowCss);
  }
  await sleep(210);
  const frame1 = snapshotVideoFrame(videoEl, canvasEl, 0.76, 480);

  if (typeof onGlowChange === 'function') {
    onGlowChange(null);
  }
  await sleep(60);
  const frame2 = snapshotVideoFrame(videoEl, canvasEl, 0.78, 480);

  return {
    image: frame0,
    burstFrames: [frame1, frame2],
    challengeToken: challenge?.challenge_token || '',
  };
}

/**
 * Prefetch-aware liveness capture: uses cached challenge if valid (<35s old),
 * otherwise fetches a fresh one, captures the ~360ms burst, and pre-warms next token.
 */
export async function acquireChallengeAndBurst({
  api,
  branchId = '',
  challengeRef,
  videoEl,
  canvasEl,
  onGlowChange = null,
}) {
  let challenge = null;
  const cached = challengeRef?.current;
  if (cached && cached.fetchedAt && Date.now() - cached.fetchedAt < 32000) {
    challenge = cached.data;
    if (challengeRef) challengeRef.current = null;
  } else {
    try {
      challenge = await api.getLivenessChallenge(branchId);
    } catch {
      challenge = null;
    }
  }

  const livenessPayload = await captureLivenessBurst({
    videoEl,
    canvasEl,
    challenge,
    onGlowChange,
  });

  // Warm the next token quietly in the background so retries stay instant
  api.getLivenessChallenge(branchId)
    .then((nextChal) => {
      if (challengeRef && nextChal?.challenge_token) {
        challengeRef.current = { data: nextChal, fetchedAt: Date.now() };
      }
    })
    .catch(() => {});

  return livenessPayload;
}
