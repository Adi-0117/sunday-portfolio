/** Resolves once every asset has decoded. `progress` is linear, 0 closed to 1 open and gone. */
export function createCurtain(canvas: HTMLCanvasElement, options: { seam: number }): Promise<(progress: number) => void>;
