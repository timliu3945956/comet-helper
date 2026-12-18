// index.js — Comet Helper Alexa skill (ask-sdk-core, Node.js 18+)

const Alexa = require('ask-sdk-core');
const { getAvailability } = require('./scraper');

const PERMIT_NAMES = { gold: 'gold', orange: 'orange', purple: 'purple', paybyspace: 'pay by space' };
const GARAGE_SPOKEN = (g) => `Parking Structure ${g.replace(/\D/g, '')}`;

// ---------- helpers ----------

/** Canonical slot ID from entity resolution (e.g. "PS3", "gold"), falling back to the raw value. */
function slotId(handlerInput, name) {
  const slot = Alexa.getSlot(handlerInput.requestEnvelope, name);
  if (!slot || !slot.value) return null;
  const res = slot.resolutions?.resolutionsPerAuthority?.[0];
  if (res?.status?.code === 'ER_SUCCESS_MATCH') return res.values[0].value.id;
  return slot.value;
}

function plural(n, word) { return `${n} ${word}${n === 1 ? '' : 's'}`; }

function describeLevel(levelData) {
  return Object.entries(levelData)
    .map(([permit, n]) => `${n} ${PERMIT_NAMES[permit] || permit}`)
    .join(' and ');
}

function totalSpaces(garage) {
  return Object.values(garage.levels).reduce(
    (sum, lvl) => sum + Object.values(lvl).reduce((a, b) => a + b, 0), 0);
}

function checkedAt(garage) {
  if (!garage.lastChecked) return '';
  // "11:08:58 a.m." -> "11:08 a.m." (no doubled period at the end of the sentence)
  return ` As of ${garage.lastChecked.replace(/:\d\d(?=\s*[ap])/i, '').replace(/\.$/, '')}.`;
}

const ERROR_SPEECH = "Sorry, I couldn't reach the UT Dallas parking site right now. Try again in a minute.";

// ---------- handlers ----------

const LaunchRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'LaunchRequest',
  handle: (h) => h.responseBuilder
    .speak('Welcome to Comet Helper. Ask me something like, how many spots are in parking structure three, or where can I park with an orange permit?')
    .reprompt('Which garage or permit do you want to check?')
    .getResponse(),
};

// "how many spots are open in PS3" / "how many spots on level 2 of PS4"
const GarageIntentHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest'
    && Alexa.getIntentName(h.requestEnvelope) === 'GarageIntent',
  async handle(h) {
    const garageId = slotId(h, 'garage');
    const level = slotId(h, 'level');

    let data;
    try { data = await getAvailability(); } catch (e) {
      console.error(e);
      return h.responseBuilder.speak(ERROR_SPEECH).getResponse();
    }

    // No garage given: summarize all of them
    if (!garageId) {
      const summary = Object.entries(data)
        .map(([g, d]) => `${GARAGE_SPOKEN(g)} has ${totalSpaces(d)}`).join(', ');
      return h.responseBuilder.speak(`Right now, ${summary} open spots.`)
        .reprompt('Want details on a specific garage?').getResponse();
    }

    const garage = data[garageId.toUpperCase()];
    if (!garage) {
      return h.responseBuilder
        .speak(`I don't have data for that garage. I can check ${Object.keys(data).map(GARAGE_SPOKEN).join(', ')}.`)
        .reprompt('Which garage?').getResponse();
    }

    if (level) {
      const lvl = garage.levels[level];
      const speech = lvl
        ? `Level ${level} of ${GARAGE_SPOKEN(garageId)} has ${describeLevel(lvl)} spots open.${checkedAt(garage)}`
        : `${GARAGE_SPOKEN(garageId)} doesn't have a level ${level}.`;
      return h.responseBuilder.speak(speech).getResponse();
    }

    const levels = Object.keys(garage.levels).sort((a, b) => b - a)
      .map((l) => `level ${l}: ${describeLevel(garage.levels[l])}`).join('. ');
    return h.responseBuilder
      .speak(`${GARAGE_SPOKEN(garageId)} has ${plural(totalSpaces(garage), 'open spot')}. ${levels}.${checkedAt(garage)}`)
      .getResponse();
  },
};

// "where can I park with a gold permit" / "where are the most pay by space spots"
const PermitIntentHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest'
    && Alexa.getIntentName(h.requestEnvelope) === 'PermitIntent',
  async handle(h) {
    const permit = slotId(h, 'permit');
    if (!permit || !PERMIT_NAMES[permit]) {
      return h.responseBuilder.speak('Which permit? Gold, orange, purple, or pay by space?')
        .reprompt('Gold, orange, purple, or pay by space?').getResponse();
    }

    let data;
    try { data = await getAvailability(); } catch (e) {
      console.error(e);
      return h.responseBuilder.speak(ERROR_SPEECH).getResponse();
    }

    // Find the garage/level with the most open spots for this permit
    const spots = [];
    for (const [g, d] of Object.entries(data)) {
      for (const [l, lvl] of Object.entries(d.levels)) {
        if (lvl[permit] !== undefined) spots.push({ g, l, n: lvl[permit] });
      }
    }
    spots.sort((a, b) => b.n - a.n);
    const total = spots.reduce((s, x) => s + x.n, 0);

    if (!spots.length || total === 0) {
      return h.responseBuilder.speak(`There are no open ${PERMIT_NAMES[permit]} spots in the garages right now.`).getResponse();
    }

    const best = spots[0];
    const runnerUp = spots[1] && spots[1].n > 0
      ? ` Next best is level ${spots[1].l} of ${GARAGE_SPOKEN(spots[1].g)} with ${spots[1].n}.` : '';
    return h.responseBuilder
      .speak(`There are ${plural(total, `open ${PERMIT_NAMES[permit]} spot`)} across the garages. `
        + `Your best bet is level ${best.l} of ${GARAGE_SPOKEN(best.g)}, with ${best.n}.${runnerUp}`)
      .getResponse();
  },
};

const HelpIntentHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest'
    && Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.HelpIntent',
  handle: (h) => h.responseBuilder
    .speak('You can ask how many spots are in a garage, like parking structure four, ask about a specific level, or ask where to park with your permit color.')
    .reprompt('What would you like to check?').getResponse(),
};

const CancelAndStopIntentHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest'
    && ['AMAZON.CancelIntent', 'AMAZON.StopIntent'].includes(Alexa.getIntentName(h.requestEnvelope)),
  handle: (h) => h.responseBuilder.speak('Good luck finding a spot!').getResponse(),
};

const FallbackIntentHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'IntentRequest'
    && Alexa.getIntentName(h.requestEnvelope) === 'AMAZON.FallbackIntent',
  handle: (h) => h.responseBuilder
    .speak("I didn't catch that. Try asking how many spots are in parking structure three.")
    .reprompt('Which garage or permit?').getResponse(),
};

const SessionEndedRequestHandler = {
  canHandle: (h) => Alexa.getRequestType(h.requestEnvelope) === 'SessionEndedRequest',
  handle: (h) => h.responseBuilder.getResponse(),
};

const ErrorHandler = {
  canHandle: () => true,
  handle(h, error) {
    console.error('Unhandled error:', error);
    return h.responseBuilder.speak('Sorry, something went wrong. Please try again.')
      .reprompt('What would you like to check?').getResponse();
  },
};

const skill = Alexa.SkillBuilders.custom()
  .addRequestHandlers(
    LaunchRequestHandler,
    GarageIntentHandler,
    PermitIntentHandler,
    HelpIntentHandler,
    CancelAndStopIntentHandler,
    FallbackIntentHandler,
    SessionEndedRequestHandler,
  )
  .addErrorHandlers(ErrorHandler)
  .withCustomUserAgent('comet-helper/v1')
  .create();

exports.skill = skill; // used by test/local-test.js
exports.handler = (event, context) => skill.invoke(event, context);
