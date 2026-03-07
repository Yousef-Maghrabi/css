# Voltkit 0.1.4 
CSS Architecture to build entprise apps professionaly 

## File Structure 

- voltkit/ `source files`
- styles/ `dist files`
- scripts/build-css.js `build css files using nodejs`

## Installation: 

1. Download files as zip and extract the folders into your project
2. Download `purgecss` `postcss` `cssnano` `autoprefixer` `nodemon` `postcss-cli`
3. Add this script in `package.json`: `"css:watch": "nodemon --watch app --watch voltkit --ext ts,tsx,js,jsx,css --exec \"node scripts/build-css.js --watch\""`

## Guide 
### Create CSS Utilities 
 | naming convention: `u-category-value` = `u-text-lg`
 create files in /voltkit/utils/category.css  
 import the file in voltkit.css 

 ### Create CSS Component 
 | naming convention: `c-name-size--variant:state` = `c-input-lg--accent:disabled`
 create files in /voltkit/components/name.css  
 import the file in voltkit.css 

## Rules 
 - Don't apply component styles seperately example `class="c-btn c-btn-lg c-btn-primary c-btn-disabled"` instead `class="c-btn-lg--primary:disabled"` 
