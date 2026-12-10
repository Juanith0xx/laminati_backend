import studioDatabase from '../config/studioDatabase.js';
import { getProductImageSignedUrl } from '../services/productImageStorage.service.js';
import { createStudioColorService, StudioInputError } from '../services/studio/studioColor.service.js';

const service = createStudioColorService({db:studioDatabase,signImage:getProductImageSignedUrl,onImageError:id=>console.warn('Studio: imagen no disponible',id)});
const handle = fn => async (req,res,next) => {
  try {
    const result=await fn(req);
    res.set('Cache-Control','no-store');
    if(result===null)return res.status(404).json({success:false,message:'Decorativo no encontrado'});
    return res.status(200).json(result);
  } catch(error){
    if(error instanceof StudioInputError)return res.status(400).json({success:false,message:error.message});
    return next(error);
  }
};
export const getStudioColorMatch=handle(req=>service.match(req.query));
export const getStudioCollections=handle(req=>service.collections(req.query));
export const getStudioDecors=handle(req=>service.list(req.query));
export const getStudioDecor=handle(req=>service.detail(req.params.code,req.query));
export const getStudioStatistics=handle(()=>service.statistics());
