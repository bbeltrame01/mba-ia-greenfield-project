export interface VideoMetadata {
  container: 'mp4' | 'webm';
  video_codec: string;
  audio_codec: string | null;
  width: number;
  height: number;
  frame_rate: number | null;
  bit_rate: number | null;
}
