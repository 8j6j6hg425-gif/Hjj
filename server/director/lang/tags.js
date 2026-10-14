// Language-neutral scene-art tags, index-aligned with every language pack's bank.
// The scene painter reads these (plus the localized visual text), so art stays
// correct whatever language the script is written in.
export const TAGS = {
  'Horror': {
    cold: ['night exterior house window glow fog', 'interior phone night'], setup: ['exterior arrive night fog', 'interior flashlight beam dust', 'interior table guestbook lamp'],
    escalate: ['interior hall dark stairs', 'interior door hall', 'interior phone night'], reveal: ['interior photograph lamp', 'interior mirror'],
    closeUp: 'close face', notOver: 'close face', together: 'exterior night fog dawn',
    settings: ['lighthouse sea cliff night', 'cabin forest night', 'house dorm night'],
  },
  'Sci-Fi': {
    cold: ['interior lab terminal screen', 'city neon rain night'], setup: ['interior lab schematic', 'interior screen lab', 'interior terminal screen'],
    escalate: ['interior door corridor lab', 'interior mirror reflection', 'interior clock lab'], reveal: ['interior core lab', 'interior hologram'],
    closeUp: 'close face', notOver: 'close face', together: 'interior lab station',
    settings: ['lab station research', 'city neon night', 'station simulation grid'],
  },
  'Space Adventure': {
    cold: ['ship warp stars', 'planet beacon stars'], setup: ['interior airlock ship', 'planet moon viewport', 'interior bridge star map hologram'],
    escalate: ['ship stars warning', 'interior hall', 'ship fighter planet'], reveal: ['interior hologram bridge', 'interior bridge'],
    closeUp: 'close face', notOver: 'close face', together: 'ship stars planet',
    settings: ['planet moon base', 'ship cargo', 'planet galaxy nebula'],
  },
  'Comedy': {
    cold: ['interior office day', 'interior whiteboard day'], setup: ['interior whiteboard diagram day', 'interior door day', 'interior door sign day'],
    escalate: ['city street day', 'interior day', 'city street crowd day'], reveal: ['interior office day', 'interior day'],
    closeUp: 'close face', notOver: 'close face', together: 'interior day',
    settings: ['mall office city day', 'church party day', 'city street day'],
  },
  'Mystery': {
    cold: ['interior clock study lamp', 'interior door envelope'], setup: ['interior study lamp', 'interior table clues lamp', 'mansion rain night window'],
    escalate: ['interior note lamp', 'interior painting study', 'interior bookcase staircase'], reveal: ['interior door lamp', 'interior photograph lamp'],
    closeUp: 'close face eyes', notOver: 'close face', together: 'interior study dawn',
    settings: ['mansion house rain night', 'cabin lodge snow night', 'school campus night'],
  },
  'Drama': {
    cold: ['sea lake golden hour sunset house', 'interior door suitcase'], setup: ['house exterior sunset', 'house steps sunset', 'interior party night window'],
    escalate: ['interior kitchen night', 'interior counter letter', 'exterior rain night'], reveal: ['close face sunset', 'interior letter lamp'],
    closeUp: 'close face sunset', notOver: 'house exterior sunset', together: 'sea lake sunset dock',
    settings: ['sea lake house sunset', 'town street sunset', 'house night city'],
  },
};
