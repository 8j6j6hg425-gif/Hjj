// In-app data-use disclosure (App Store guideline 5.1 posture).
import { h, icon } from '../ui.js';
import { t } from '../i18n.js';

export async function render() {
  const sec = (title, ...p) => h('section', { class: 'card stack', style: { marginBottom: '12px' } }, h('b', { style: { fontSize: '15px' } }, t(title)), ...p.map((x) => h('p', { class: 'muted', style: { margin: 0 } }, t(x))));
  return { el: h('div', { class: 'screen' },
    h('div', { class: 'subbar' }, h('button', { class: 'iconbtn', 'aria-label': t('Back'), onclick: () => history.back() }, icon('back')), h('div', { class: 'title' }, t('Data use & consent'))),
    h('div', { class: 'pad' },
      sec('What we store', 'Your display name, username, language and optional avatar. Movie ideas, Director chats, scripts and rendered episode data. Comments, likes and reactions inside your groups. Voice notes you upload are transcribed and not kept.'),
      sec('Faces & consent', 'A friend’s photo is uploaded by the person who invites them and kept private. It is shown only to the invitee on their approval page until they approve it themselves.', 'When someone approves, we store a consent receipt: SHA-256 hashes of the exact photos (the invite photo plus the 3–5 they add), the time, a hashed device fingerprint, a hash of the phone number the text went to, and the scope (this movie or all of the creator’s movies).', 'Faces render only with a valid receipt — checked every time an episode loads and every time a photo is requested. Revoking is one tap: future renders are blocked immediately and published episodes are flagged.'),
      sec('Phone numbers', 'Invites are sent as normal text messages (or your share sheet) from your own phone. We keep the number to bind the approval to it (the invitee confirms its last 4 digits) and show only the last 4 digits to the creator afterwards. We never text anyone ourselves.'),
      sec('Sharing', 'Episodes are visible only to their cast & crew. An episode can leave the group (private link or MP4) only when every person whose face is in it approves. Anyone can mark themselves not shareable.'),
      sec('AI & honesty', 'v1 episodes are animatics — stylized animation-art scenes with motion, character cards and text-to-speech. They are not photorealistic video of anyone. Scripts come from the Director: Claude when the server has an API key, otherwise built-in templates. Celebrities, public figures and copyrighted characters are refused.'),
      sec('Age', 'Pocket Premiere v1 is 18+. Likeness features require both the creator and every cast member to confirm they are 18 or older.'),
      sec('Delete', 'You can delete your account from your profile. Deleting revokes every consent you’ve given and flags episodes you appear in.'))) };
}
