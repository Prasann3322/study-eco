
export const SOUNDS = {
  MESSAGE: 'https://assets.mixkit.co/active_storage/sfx/2354/2354-preview.mp3', // Subtle tech bloop
  MENTION: 'https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3', // Sharper notification
  CLICK: 'https://assets.mixkit.co/active_storage/sfx/2568/2568-preview.mp3', // Clean click
  SUCCESS: 'https://assets.mixkit.co/active_storage/sfx/2013/2013-preview.mp3', // Rewarding ding
};

class SoundService {
  private static instance: SoundService;
  private audios: Map<string, HTMLAudioElement> = new Map();
  private isMuted: boolean = false;

  private constructor() {
    // Preload sounds
    Object.values(SOUNDS).forEach((url) => {
      const audio = new Audio(url);
      audio.preload = 'auto';
      this.audios.set(url, audio);
    });

    const savedMute = localStorage.getItem('sound_muted');
    this.isMuted = savedMute === 'true';
  }

  public static getInstance(): SoundService {
    if (!SoundService.instance) {
      SoundService.instance = new SoundService();
    }
    return SoundService.instance;
  }

  public setMute(muted: boolean) {
    this.isMuted = muted;
    localStorage.setItem('sound_muted', String(muted));
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public play(soundUrl: string) {
    if (this.isMuted) return;

    const audio = this.audios.get(soundUrl);
    if (audio) {
      // Create a shallow clone or reset to play multiple times quickly
      const playPromise = audio.cloneNode() as HTMLAudioElement;
      playPromise.volume = 0.4;
      playPromise.play().catch((e) => console.log('Audio play failed', e));
    }
  }
}

export const soundService = SoundService.getInstance();
