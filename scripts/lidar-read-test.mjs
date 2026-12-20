import { fromUrl } from 'geotiff'
import proj4 from 'proj4'
proj4.defs('EPSG:3979', '+proj=lcc +lat_1=49 +lat_2=77 +lat_0=49 +lon_0=-95 +x_0=0 +y_0=0 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs')
const lon= -79.404979, lat=43.6686
const [x,y]=proj4('EPSG:4326','EPSG:3979',[lon,lat])
console.log('projected',x,y)
const url='https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-lidar/TRCA-GTA_2023-1m-dsm.tif'
const tiff=await fromUrl(url,{allowFullFile:false,cache:false})
const image=await tiff.getImage()
const [minX,minY,maxX,maxY]=image.getBoundingBox()
const res=image.getResolution()[0]
const half=600
const west=x-half,east=x+half,south=y-half,north=y+half
const px0=Math.floor((west-minX)/res), px1=Math.ceil((east-minX)/res)
const py0=Math.floor((maxY-north)/res), py1=Math.ceil((maxY-south)/res)
console.log('window pixels',px0,py0,px1,py1,'size',px1-px0,py1-py0)
console.time('read')
const [raster]=await image.readRasters({window:[px0,py0,px1,py1],width:512,height:512,samples:[0],interleave:false})
console.timeEnd('read')
console.log('array',raster.length,raster.constructor.name,'minmax',Math.min(...raster.slice(0,1000)),Math.max(...raster.slice(0,1000)))
// sample center and min/max of whole
let mn=Infinity,mx=-Infinity
for(const v of raster){if(v>mn){} if(Number.isFinite(v)){if(v<mn)mn=v;if(v>mx)mx=v}}
console.log('finite minmax',mn,mx,'nodata',image.getGDALNoData())
