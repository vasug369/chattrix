import { asyncHandler } from '../utils/asyncHandler.js';
import { buildExport } from '../services/exportService.js';

export const exportMyData = asyncHandler(async (req, res) => {
  const data = await buildExport(req.user._id);
  const day = data.exportedAt.slice(0, 10);
  res.set('Content-Disposition', `attachment; filename="chattrix-export-${day}.json"`);
  res.set('Cache-Control', 'no-store');
  res.status(200).json({ success: true, data });
});
