/* Bus Radio: everything you are likely to change lives here.
   Placeholders are marked TODO. */
export const BUS_CONFIG = {
  brand: 'Bus Radio',                                  // the English name, shown under the headline
  busName: 'Shri Jai Balaji',                          // painted on the side of the bus, the same in every language
  hours: 'On air 24 hours',

  support: {
    // the email, phone and WhatsApp number come from Admin -> Settings -> Business details
    // (app/(radio)/page.tsx); empty there, they are not shown at all
    whatsapp: '',
    whatsappText: 'Hi Bus Radio, I need help with',
    phone: '',
    email: '',
  },

  // Your own scenery. Each layer can be a transparent PNG strip whose left and right edges match,
  // so it repeats with no seam. ratio = image width / height. Leave a layer out to keep the drawn one.
  // e.g. far: { src: media/far.png, ratio: 5 }
  // Horn sounds, played one per tap of the bus, in turn. Put the files in public/media/horns/ and list
  // them here, e.g. horns: ['/media/horns/horn1.mp3', '/media/horns/horn2.mp3']. Use only sounds you
  // made, bought, or have written permission to use. Empty: the bus bounces but stays silent.
  horns: ['/media/horns/tn-bus.mp3', '/media/horns/private-bus.mp3', '/media/horns/airhorn.mp3'],

  scene: {
    // Painted scenery layers (see ART-BRIEF.md). Each is a seamless strip in public/media/scene/.
    // ratio = width / height of the image; night = optional night version.
    // e.g. far: { src: '/media/scene/far.webp', night: '/media/scene/far-night.webp', ratio: 5 },
    layers: {},
    // Blender renders (art/SCENERY-PLAN.md): art/blender/render.py writes the strips and the bus into
    // public/media/scene/ and lists what is complete in this file. Anything it does not list stays drawn.
    // Painted layers above win over renders. null turns renders off.
    renders: '/media/scene/renders.json',
    // Your own sky images, one per weather, used as they are (they replace the built-in ones).
    // A wide strip whose left and right edges join, with the sky above the hills; for example
    // skies: { cloudy: 'media/my-cloudy-sky.webp', storm: 'media/my-storm.webp' }
    // Weathers: clear, cloudy, rain, overcast, drizzle, storm, fog, snow.
    skies: {},
  },

  // The language used in India when we cannot tell the state, and the one used outside India.
  defaultLang: 'hi',
  abroadLang: 'en',

  // Which language a visitor's state gets. Any state not listed gets defaultLang.
  stateLang: {
    'Tamil Nadu': 'ta', 'Puducherry': 'ta',
    'Kerala': 'ml', 'Lakshadweep': 'ml',
    'Karnataka': 'kn',
    'Andhra Pradesh': 'te', 'Telangana': 'te',
  },

  // Per language: the headline and a few words, plus your playlists on Spotify and YouTube Music.
  // Spotify links are still searches (TODO: your own Spotify playlists). YouTube Music links open Bus Radio's own playlists.
  langs: {
    en: {
      name: 'English', short: 'En', locale: 'en-IN',
      headline: 'Radio on the Road',
      riders: 'on board',
      book: 'Book ticket',
      more: 'Know more',
      spotify: 'https://open.spotify.com/search/bollywood%20retro',
      ytmusic: 'https://music.youtube.com/playlist?list=PLplXQ2cg9B_qrCVd1J_iId5SvP8Kf_BfS',   // Bus Radio's own playlist
    },
    hi: {
      name: 'हिन्दी', short: 'हि', locale: 'hi-IN',
      headline: 'सफ़र का रेडियो',
      riders: 'यात्री सवार',
      book: 'टिकट बुक करें',
      more: 'और जानें',
      spotify: 'https://open.spotify.com/search/hindi%20retro',
      ytmusic: 'https://music.youtube.com/playlist?list=PLxS10Q6YmENIjQIgRVGa26GYTTzCwAB0E',   // Bus Radio's own playlist
    },
    ta: {
      name: 'தமிழ்', short: 'த', locale: 'ta-IN',
      headline: 'பயண வானொலி',
      riders: 'பயணிகள்',
      book: 'டிக்கெட் புக் செய்',
      more: 'மேலும் அறிய',
      spotify: 'https://open.spotify.com/search/tamil%20hits',
      ytmusic: 'https://music.youtube.com/playlist?list=PLA-8U9tOtMXuKC73hzrSdrMIvSj0ilb11',   // Bus Radio's own playlist
    },
    te: {
      name: 'తెలుగు', short: 'తె', locale: 'te-IN',
      headline: 'ప్రయాణ రేడియో',
      riders: 'ప్రయాణికులు',
      book: 'టికెట్ బుక్ చేయండి',
      more: 'మరింత తెలుసుకోండి',
      spotify: 'https://open.spotify.com/search/telugu%20hits',
      ytmusic: 'https://music.youtube.com/playlist?list=PLH40YccNHRit0dIhDDnktwk3Y2d_M1e85',   // Bus Radio's own playlist
    },
    ml: {
      name: 'മലയാളം', short: 'മ', locale: 'ml-IN',
      headline: 'യാത്രാ റേഡിയോ',
      riders: 'യാത്രക്കാർ',
      book: 'ടിക്കറ്റ് ബുക്ക് ചെയ്യൂ',
      more: 'കൂടുതൽ അറിയാം',
      spotify: 'https://open.spotify.com/search/malayalam%20hits',
      ytmusic: 'https://music.youtube.com/playlist?list=PLkX31-lqoSPdV5dI4SQPTYxxlwRiSOLzD',   // Bus Radio's own playlist
    },
    kn: {
      name: 'ಕನ್ನಡ', short: 'ಕ', locale: 'kn-IN',
      headline: 'ಪ್ರಯಾಣ ರೇಡಿಯೋ',
      riders: 'ಪ್ರಯಾಣಿಕರು',
      book: 'ಟಿಕೆಟ್ ಬುಕ್ ಮಾಡಿ',
      more: 'ಇನ್ನಷ್ಟು ತಿಳಿಯಿರಿ',
      spotify: 'https://open.spotify.com/search/kannada%20hits',
      ytmusic: 'https://music.youtube.com/playlist?list=PLbQxlCkyj1am8PYMR6YT69R_h4ywhjPe-',   // Bus Radio's own playlist
    },
  },

  // There is no server yet, so the passenger count is an estimate that rises and falls with the
  // time of day, the same for everyone at the same moment. Switch to real counts with the Node backend.
  riders: { simulated: true, base: 120, peak: 900 },
};
