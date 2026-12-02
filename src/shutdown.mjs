const controller=new AbortController();
export const shutdownSignal=controller.signal;
export function abortWork(){controller.abort();}
