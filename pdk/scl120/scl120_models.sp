* SCL 1.2um CMOS Technology Device Models (BSIM3v3 / Level 3 Approximation)
* Process: SCL 1.2um 11-Mask Twin-Well CMOS
* Nominal Supply: 5.0V, Temp: 25C

.model nmos_scl nmos (
+ level=3
+ tox=2.5e-8
+ nsub=3.5e16
+ vto=0.75
+ u0=650
+ kp=5.5e-5
+ gamma=0.6
+ phi=0.65
+ rd=15
+ rs=15
+ cbd=2.0e-14
+ cbs=2.0e-14
+ cj=2.5e-4
+ cjsw=3.5e-10
+ cgso=3.0e-10
+ cgdo=3.0e-10
+ js=1.0e-6
+ pb=0.8
+ mj=0.5
+ mjsw=0.33
+ xj=0.3u
+ ld=0.15u
)

.model pmos_scl pmos (
+ level=3
+ tox=2.5e-8
+ nsub=2.5e16
+ vto=-0.80
+ u0=220
+ kp=2.2e-5
+ gamma=0.5
+ phi=0.65
+ rd=25
+ rs=25
+ cbd=2.5e-14
+ cbs=2.5e-14
+ cj=3.0e-4
+ cjsw=4.0e-10
+ cgso=3.0e-10
+ cgdo=3.0e-10
+ js=1.0e-6
+ pb=0.8
+ mj=0.5
+ mjsw=0.33
+ xj=0.35u
+ ld=0.18u
)
