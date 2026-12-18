import { Composition } from 'remotion';
import { StayOrGo } from './StayOrGo';

export const RemotionRoot: React.FC = () => (
  <Composition id="StayOrGo" component={StayOrGo} durationInFrames={420} fps={30} width={1920} height={1080} />
);
