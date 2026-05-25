import { Timestamp } from 'firebase/firestore';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  status: 'online' | 'offline' | 'busy' | 'idle';
  bio?: string;
  lastSeen: Timestamp;
  profanityFilterEnabled?: boolean;
  theme?: 'dark' | 'light';
  notificationsEnabled?: boolean;
  soundsEnabled?: boolean;
}

export interface Channel {
  id: string;
  name: string;
  description?: string;
  createdAt: Timestamp;
}

export interface Message {
  id?: string;
  content: string;
  type: 'text' | 'image' | 'video';
  senderId: string;
  senderName: string;
  senderPhotoURL?: string;
  createdAt: Timestamp;
  isAdminMessage?: boolean;
  isBot?: boolean;
  reactions?: Record<string, string[]>; // emoji -> array of userIds
  fileName?: string;
  fileSize?: number;
  caption?: string;
  replyTo?: {
    id: string;
    content: string;
    senderName: string;
  };
}
