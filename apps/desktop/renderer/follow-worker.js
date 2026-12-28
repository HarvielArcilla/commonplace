// Following what moves in a video, in a thread of its own: given its
// pictures in order, where things went (@commonplace/video/follow).

import { boxFollower, gray, wholeFollower } from '@commonplace/video/follow'

let follow = null
self.onmessage = ({ data }) => {
  if (data.begin) { follow = data.box ? boxFollower(data.box) : wholeFollower(); return }
  const { rgba, w, h } = data
  self.postMessage(follow(gray(rgba), w, h))
}
