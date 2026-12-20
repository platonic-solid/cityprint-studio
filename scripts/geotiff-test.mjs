import { fromUrl } from 'geotiff'
const url='https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-lidar/TRCA-GTA_2023-1m-dsm.tif'
console.log('opening',url)
const tiff=await fromUrl(url,{allowFullFile:false,cache:false})
const image=await tiff.getImage()
console.log('size',image.getWidth(),image.getHeight())
console.log('bbox',image.getBoundingBox())
console.log('res',image.getResolution())
console.log('geoKeys',image.getGeoKeys())
console.log('samples',image.getSamplesPerPixel(),image.getBitsPerSample())
