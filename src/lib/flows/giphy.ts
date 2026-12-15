/**
 * Shared Giphy picker constants and response shape.
 *
 * Kept free of server code so the builder's GIF node can import the types.
 */

export const DEFAULT_GIPHY_QUERY = "happy";
export const GIPHY_RESULT_LIMIT = 18;

export type GiphyResult = {
  id: string;
  title: string;
  /** Full GIF URL stored on the GIF node. */
  url: string;
  /** Small preview shown in the picker grid. */
  previewUrl: string;
};

export type GiphySearchPage = {
  results: GiphyResult[];
  /** Offset that was requested from Giphy. */
  offset: number;
  /** Offset to request for the next batch. */
  nextOffset: number;
  hasMore: boolean;
};
