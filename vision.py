import cv2
import numpy as np
from typing import List, Tuple, Dict, Any


def rectify_fabric_image(
    image_path: str,
    src_points: List[Tuple[float, float]],
    target_width_mm: float,
    target_height_mm: float,
    px_per_mm: float = 2.0,
) -> Dict[str, Any]:
    """
    Computes perspective homography using OpenCV getPerspectiveTransform,
    warps the photograph into a metric coordinate system (mm),
    and extracts an initial fabric mask & simplified outer contour.
    """
    img = cv2.imread(image_path)
    if img is None:
        raise ValueError(f"Unable to read image at {image_path}")

    out_w = int(round(target_width_mm * px_per_mm))
    out_h = int(round(target_height_mm * px_per_mm))

    src = np.array(src_points, dtype=np.float32)
    dst = np.array(
        [[0, 0], [out_w, 0], [out_w, out_h], [0, out_h]], dtype=np.float32
    )

    matrix = cv2.getPerspectiveTransform(src, dst)
    rectified = cv2.warpPerspective(img, matrix, (out_w, out_h))

    # Estimate fabric boundary via GrabCut/Otsu segmentation in LAB color space
    lab = cv2.cvtColor(rectified, cv2.COLOR_BGR2LAB)
    l_channel = lab[:, :, 0]
    blur = cv2.GaussianBlur(l_channel, (5, 5), 0)
    _, binary_mask = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)

    kernel = np.ones((5, 5), np.uint8)
    cleaned = cv2.morphologyEx(binary_mask, cv2.MORPH_CLOSE, kernel)
    cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_OPEN, kernel)

    contours, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    outer_polygon_mm: List[Dict[str, float]] = []
    if contours:
        largest = max(contours, key=cv2.contourArea)
        epsilon = 0.008 * cv2.arcLength(largest, True)
        approx = cv2.approxPolyDP(largest, epsilon, True)
        outer_polygon_mm = [
            {
                "x": round(float(pt[0][0]) / px_per_mm, 2),
                "y": round(float(pt[0][1]) / px_per_mm, 2),
            }
            for pt in approx
        ]

    return {
        "homography": matrix.tolist(),
        "width_mm": target_width_mm,
        "height_mm": target_height_mm,
        "outer_boundary_mm": outer_polygon_mm,
    }
