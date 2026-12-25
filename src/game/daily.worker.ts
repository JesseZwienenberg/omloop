import { daily } from './generate';

onmessage = (e: MessageEvent<string>) => {
  const { twist, ...rest } = daily(e.data);
  postMessage({ ...rest, twist: twist.id });
};
