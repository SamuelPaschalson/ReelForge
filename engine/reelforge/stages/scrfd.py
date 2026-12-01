"""SCRFD face detector (InsightFace) via onnxruntime.

A stronger, more accurate alternative to YuNet, used for the higher model tiers.
Ships in three sizes (committed under engine/models/):
    scrfd_500m.onnx  ~2.5 MB  fast          (Flash tier)
    scrfd_2.5g.onnx  ~3.3 MB  balanced      (Pro tier)
    scrfd_10g.onnx   ~17 MB   most accurate (Max tier)

Returns face boxes in the input frame's pixel coordinates, so it drops into
reframe.detect_faces alongside the YuNet/Haar paths. Pure NumPy decode (anchor
distance regression + NMS), mirroring the InsightFace reference implementation.
"""

from __future__ import annotations

import numpy as np

_STRIDES = (8, 16, 32)
_NUM_ANCHORS = 2


def _nms(dets: np.ndarray, thresh: float) -> list[int]:
    x1, y1, x2, y2, scores = dets[:, 0], dets[:, 1], dets[:, 2], dets[:, 3], dets[:, 4]
    areas = (x2 - x1 + 1) * (y2 - y1 + 1)
    order = scores.argsort()[::-1]
    keep = []
    while order.size > 0:
        i = order[0]
        keep.append(i)
        xx1 = np.maximum(x1[i], x1[order[1:]])
        yy1 = np.maximum(y1[i], y1[order[1:]])
        xx2 = np.minimum(x2[i], x2[order[1:]])
        yy2 = np.minimum(y2[i], y2[order[1:]])
        w = np.maximum(0.0, xx2 - xx1 + 1)
        h = np.maximum(0.0, yy2 - yy1 + 1)
        inter = w * h
        iou = inter / (areas[i] + areas[order[1:]] - inter)
        order = order[np.where(iou <= thresh)[0] + 1]
    return keep


class SCRFD:
    """Loads an SCRFD ONNX model and detects faces. One instance per process."""

    def __init__(self, model_path: str, input_size: int = 640, conf: float = 0.5, nms: float = 0.4):
        import onnxruntime as ort

        so = ort.SessionOptions()
        so.intra_op_num_threads = 0  # let ORT pick; the box is small
        self.session = ort.InferenceSession(model_path, sess_options=so, providers=["CPUExecutionProvider"])
        self.input_name = self.session.get_inputs()[0].name
        self.output_names = [o.name for o in self.session.get_outputs()]
        self.input_size = int(input_size)
        self.conf = conf
        self.nms = nms
        self.fmc = len(_STRIDES)  # 3 feature maps (strides 8/16/32)
        self._centers: dict[tuple, np.ndarray] = {}

    def _anchor_centers(self, h: int, w: int, stride: int) -> np.ndarray:
        key = (h, w, stride)
        c = self._centers.get(key)
        if c is None:
            # (x, y) grid * stride, each location repeated _NUM_ANCHORS times.
            ys, xs = np.mgrid[:h, :w]
            c = np.stack([xs, ys], axis=-1).astype(np.float32).reshape(-1, 2) * stride
            c = np.stack([c] * _NUM_ANCHORS, axis=1).reshape(-1, 2)
            self._centers[key] = c
        return c

    def detect(self, bgr_frame) -> list[tuple[float, float, float, float, float]]:
        """Return [(cx, cy, w, h, score), ...] in bgr_frame pixel coordinates."""
        import cv2

        h0, w0 = bgr_frame.shape[:2]
        size = self.input_size
        # Letterbox into size x size, top-left, preserving aspect.
        ratio = min(size / w0, size / h0)
        nw, nh = int(round(w0 * ratio)), int(round(h0 * ratio))
        resized = cv2.resize(bgr_frame, (nw, nh))
        canvas = np.zeros((size, size, 3), dtype=np.uint8)
        canvas[:nh, :nw] = resized
        blob = cv2.dnn.blobFromImage(canvas, 1.0 / 128.0, (size, size), (127.5, 127.5, 127.5), swapRB=True)

        outs = self.session.run(self.output_names, {self.input_name: blob})

        scores_all, boxes_all = [], []
        for idx, stride in enumerate(_STRIDES):
            scores = outs[idx].ravel()
            bbox_preds = outs[idx + self.fmc] * stride
            fh, fw = size // stride, size // stride
            centers = self._anchor_centers(fh, fw, stride)
            n = min(len(centers), len(scores), len(bbox_preds))
            centers, scores, bbox_preds = centers[:n], scores[:n], bbox_preds[:n]
            keep = np.where(scores >= self.conf)[0]
            if keep.size == 0:
                continue
            c, d = centers[keep], bbox_preds[keep]
            x1 = c[:, 0] - d[:, 0]
            y1 = c[:, 1] - d[:, 1]
            x2 = c[:, 0] + d[:, 2]
            y2 = c[:, 1] + d[:, 3]
            boxes_all.append(np.stack([x1, y1, x2, y2], axis=-1))
            scores_all.append(scores[keep])

        if not boxes_all:
            return []
        boxes = np.vstack(boxes_all) / ratio  # back to original frame coords
        scores = np.concatenate(scores_all)
        dets = np.hstack([boxes, scores[:, None]]).astype(np.float32)
        keep = _nms(dets, self.nms)
        out = []
        for i in keep:
            x1, y1, x2, y2, sc = dets[i]
            bw, bh = max(1.0, x2 - x1), max(1.0, y2 - y1)
            out.append(((x1 + x2) / 2.0, (y1 + y2) / 2.0, bw, bh, float(sc)))
        return out
