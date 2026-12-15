export const NODE_WIDTH = 230
export const NODE_HEADER_HEIGHT = 36
export const PORT_TOP_OFFSET = 40
export const PORT_ROW_HEIGHT = 24

export function portCenterY(portIndex: number): number {
  return PORT_TOP_OFFSET + portIndex * PORT_ROW_HEIGHT + PORT_ROW_HEIGHT / 2
}
