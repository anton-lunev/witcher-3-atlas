import Icon from "ol/style/Icon";

// Safe: every image is an atlas canvas or a same-origin file, and neither taints a canvas.
// Skips ol's per-image taint probe. Not @api: recheck past ol 10.11.0; clone() gives a plain Icon.
export class SameOriginIcon extends Icon {
  override getHitDetectionImage(): ReturnType<Icon["getHitDetectionImage"]> {
    return this.getImage(1);
  }
}
