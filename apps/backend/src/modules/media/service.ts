import Album from "./models/album";
import MediaFile from "./models/media_file";
import AlbumMedia from "./models/album-media";
import Folder from "./models/folder";
import MediaComment from "./models/media-comment";
import AlbumReviewLink from "./models/album-review-link";
import AlbumReviewAnswer from "./models/album-review-answer";
import MediaAttachment from "./models/media-attachment";
import { MedusaService } from "@medusajs/framework/utils";

class MediaService extends MedusaService({
  Album,
  MediaFile,
  AlbumMedia,
  Folder,
  MediaComment,
  AlbumReviewLink,
  AlbumReviewAnswer,
  MediaAttachment,
}) {
  constructor() {
    super(...arguments)
  }
}

export default MediaService;
