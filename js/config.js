// PUBLIC configuration. Safe to commit: it contains no secrets, only the *shape* of your lock.
//
// After you create your vault in the setup wizard, it shows you a block of JSON ("profile").
// Paste it below (replace `null`) and commit this file. Then any device that opens your hosted page
// goes straight to the unlock screen. Leave it as null to run the setup wizard.
//
// What is in a profile: a random salt, the KDF cost, the TYPE of each identification layer (and optionally
// its prompt text), and your database URLs. Not in a profile: your answers, your key, or your data.
export default {
  profile: null,
};
