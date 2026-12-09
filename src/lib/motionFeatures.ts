// B2-10 (PERF-005): animation features load after the first paint (LazyMotion in main.tsx).
// domMax = gestures, drag and layout animations (the navigation dock uses `layout`).
import { domMax } from 'framer-motion';
export default domMax;
