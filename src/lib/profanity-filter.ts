const ABUSIVE_WORDS = [
  'badword', 'stupid', 'idiot', 'hate', 'kill', 'ugly', 'shut up', 'stfu', 'die', 'dumb', 
  'loser', 'trash', 'garbage', 'worthless', 'horrible', 'mean', 'jerk',
  'fuck', 'shit', 'ass', 'bitch', 'bastard', 'cunt', 'dick', 'pussy', 'fag', 'nigger',
  'fuck you', 'motherfucker', 'asshole', 'dammit', 'piss', 'cock', 'whore', 'slut'
];

export const filterContent = (text: string): { filtered: boolean; content: string } => {
  let filteredContent = text;
  let hasProfanity = false;

  for (const word of ABUSIVE_WORDS) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    if (regex.test(filteredContent)) {
      hasProfanity = true;
      filteredContent = filteredContent.replace(regex, '[CONTENT REMOVED: Please maintain a respectful environment]');
    }
  }

  return { filtered: hasProfanity, content: filteredContent };
};
