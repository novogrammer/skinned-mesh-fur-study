import { chromium } from 'playwright'
import assert from 'node:assert/strict'

const browser = await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome'})
try {
  for (const mode of ['webgl','auto']) {
    const page = await browser.newPage({viewport:{width:1050,height:720},reducedMotion:'no-preference'})
    const errors = []
    page.on('pageerror',e=>errors.push(e.message))
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text())})
    await page.goto((process.env.BASE_URL || 'http://127.0.0.1:5173/')+'?backend='+mode)
    await page.waitForFunction(()=>document.querySelector('#fps').textContent !== '–',null,{timeout:10000})
    console.log(await page.locator('small').innerText(),await page.locator('#stats').innerText(),errors)
    if (mode==='webgl') assert.match(await page.locator('small').innerText(),/WebGL 2/)
    await page.getByText('動き',{exact:true}).click()
    // Freeze the skeleton and isolate gravity. At zero gravity, wind and
    // inertia, the ribbons should settle to a different pose than under load.
    for (const id of ['speed','wind','inertia','gravity']) await page.locator('#'+id).press('Home')
    const stage = page.locator('canvas')
    await page.waitForTimeout(600)
    const unloaded = await stage.screenshot()
    await page.locator('#gravity').press('End')
    await page.waitForTimeout(600)
    const loaded = await stage.screenshot()
    assert.ok(!unloaded.equals(loaded),'Gravity must change the fur with stationary bones')
    await page.locator('#reset').click()
    await page.locator('#wind').press('End')
    await page.locator('#speed').press('End')
    await page.locator('#damping').press('Home')
    await page.waitForTimeout(500)
    await page.screenshot({path:'/tmp/fur-'+mode+'-motion.png'})
    await page.locator('#play').click()
    await page.getByText('見た目',{exact:true}).click()
    await page.locator('#length').press('End')
    await page.getByText('構造',{exact:true}).click()
    await page.locator('#inspect').check()
    const segments = page.locator('#segments')
    for (const links of [4,5,3,5]) {
      await segments.selectOption(String(links))
      await page.waitForFunction(total=>Number(document.querySelector('#vertices').textContent.replace(/\D/g,''))===total,
        10304 + 680*2*(links+1),{timeout:4000})
    }
    await page.locator('#simulate').uncheck()
    await page.locator('#wire').check()
    await page.waitForTimeout(250)
    const faces = await page.locator('#triangles').innerText()
    await page.screenshot({path:'/tmp/'+mode+'-wire.png'})
    await page.locator('#wire').uncheck()
    await page.locator('#simulate').check()
    await page.locator('#play').click()
    await segments.selectOption('4')
    await segments.selectOption('5')
    await page.waitForTimeout(550)
    await page.screenshot({path:'/tmp/'+mode+'-nodes.png'})
    assert.equal(await page.locator('#triangles').innerText(),faces)
    console.log('nodes',await page.locator('#stats').innerText(),errors.slice(0,1))
    await page.locator('#toggle').click()
    await page.waitForFunction(()=>document.querySelector('#vertices').textContent.replace(/\D/g,'')==='10304')
    console.log('off',await page.locator('#stats').innerText())
    await page.locator('#reset').click()
    assert.equal(await segments.inputValue(),'3')
    assert.equal(await page.locator('#inspect').isChecked(),false)
    assert.equal(await page.locator('#wind').inputValue(),'3')
    assert.equal(await page.locator('#speed').inputValue(),'1')
    await page.setViewportSize({width:390,height:844})
    await page.waitForTimeout(500)
    await page.screenshot({path:'/tmp/fur-'+mode+'-mobile.png'})
    assert.deepEqual(errors,[])
    await page.close()
  }
} finally {
  await browser.close()
}
