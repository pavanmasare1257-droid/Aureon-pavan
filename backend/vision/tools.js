'use strict';
/**
 * Optional: let the normal chat/voice Gemini AGENT itself trigger a camera description
 * (function-calling), instead of only a fixed voice phrase. Wire this declaration into
 * wherever Aureon already registers its other tools (battery/alarm/etc), and the handler
 * into the tool-call dispatcher. Android side still does the actual capture — this just
 * tells the model such a tool exists; `handler` here is a thin pass-through for when the
 * backend itself proxies the call (most setups will instead let the Android app call
 * AureonVisionPlugin directly, since only the phone has a camera).
 */
const declaration = {
  name: 'describe_camera_view',
  description: 'Phone ke camera se abhi ek photo leke, usme kya dikh raha hai (log kya kar rahe hain, cheezein, jagah) describe karta hai. Sirf jab owner explicitly pooche ("samne kya hai", "yeh kya hai", "describe karo") tab use karo.',
  parameters: { type: 'OBJECT', properties: {}, required: [] },
};
module.exports = { declaration };
